# 设计方案：让 Web 版 Multica 也能调用 CLI（本地 + 远端 Cloud）

> 状态：草案 · 2026-11-28
> 范围：Web GUI 无需下载桌面版即可触发 CLI 执行；本地机器与远端 Cloud 环境均支持。

---

## 1. 现状分析

### 1.1 当前架构（简化）

```
┌──────────────┐      WebSocket (daemonws)      ┌──────────────┐
│  Web GUI     │◄────── Query/WS events ──────►│ Multica Server│
│  (浏览器)    │                                │  (Go + Chi)  │
└──────────────┘                                └──────┬───────┘
                                                       │ WS RPC (claim/heartbeat)
                                                ┌──────▼───────┐
                                                │  Daemon 进程  │  ← 只能跑在
                                                │ (multica CLI) │    有 CLI 的机器上
                                                └──────┬───────┘
                                                       │ exec.Command
                                                ┌──────▼───────┐
                                                │  codex / claude│
                                                │  cursor / ...  │
                                                └──────────────┘
```

- **桌面版**：内嵌管理一个 named-profile daemon，自动注册本地 CLI。
- **CLI daemon**（`multica daemon start`）：已有独立进程，Web onboarding 已提供安装步骤（`step-platform-fork.tsx`），但用户感知不到它是"不装桌面版的替代路径"。
- **Cloud computer**：onboarding 中已是占位卡片（"Coming soon"），类型系统 `AgentRuntimeMode = "local" | "cloud"` 已预留。
- **Qoder Cloud bridge**（`server/cmd/qoder-runtime`）：已证明服务端可托管一个"桥接进程"连接远端 Agent API。

### 1.2 核心约束

| 约束 | 说明 |
|------|------|
| 浏览器沙箱 | Web 页面无法 `exec.Command`，无法扫描本地 `$PATH` |
| CLI 依赖 | 第三方 CLI（codex, claude…）是本地二进制，依赖用户的 API key / OAuth session |
| Daemon 协议 | Server ↔ Daemon 通过 WS 双向 RPC（claim / heartbeat / stream），与前端无关 |

**结论**：Web GUI 不能直接调用 CLI——它需要一个"代理进程"在某台机器上运行。但这个代理进程不一定是桌面版。

---

## 2. 方案总览

三层递进，逐步解锁：

| 层级 | 描述 | 前置条件 | 用户体验 |
|------|------|----------|----------|
| **L1: CLI daemon** | 用户在本地装 `multica` CLI，跑 `multica setup` | 已实现，优化引导 | Web 网页上看到 runtime 上线 |
| **L2: Browser Companion** | 浏览器扩展 + Native Messaging，免装桌面版 | 新开发 | 一键连接，daemon 自动启动 |
| **L3: Cloud Runtime** | Multica 托管或用户自带云端 VM，预装 CLI | 新开发 | 纯浏览器，零本地安装 |

---

## 3. 各层详细设计

### 3.1 L1 — CLI Daemon 引导优化（Web 上用本地 CLI，不装桌面版）

**现状**：CLI daemon 已完整支持 `multica setup` → 自动注册 runtime → Web UI 轮询看到。onboarding 已有此卡片。

**改进点**（纯 Web UI + 文档）：

| 改动 | 位置 | 说明 |
|------|------|------|
| 提升卡片优先级 | `step-platform-fork.tsx` | "Install CLI" 从次按钮提升为 Web 场景的推荐路径（桌面版降为"如果你偏好 GUI"） |
| 一键复制命令 | onboarding dialog | 复制 `curl -fsSL https://get.multica.ai | sh && multica setup` |
| 实时探测 | 已有 `useRuntimePicker` 2s 轮询 | 保持不变 |
| Runtime 页入口 | `packages/views/runtimes/` | 在 Runtime Machines 页面顶部加"这台电脑没显示？安装 CLI →"链接，直达引导弹窗 |
| Docs | `apps/docs/content/docs/cli.mdx` | 新增"纯 Web 用户安装 CLI"章节，区分桌面版与独立 CLI |

**适用场景**：开发者/技术用户，接受一条终端命令。

---

### 3.2 L2 — Browser Companion（浏览器扩展 + Native Messaging）

**目标**：不想装桌面版也不想手动跑终端命令的用户，通过浏览器扩展一键建立本地代理。

#### 架构

```
┌────────────┐   Native Messaging    ┌──────────────────┐
│ Browser Ext │◄────────────────────►│ Companion Host    │
│ (Chrome/FF) │  (stdio JSON-RPC)    │ (轻量 Go binary,  │
└────────────┘                       │  无 GUI shell)    │
                                     │  = multica daemon │
                                     └────────┬─────────┘
                                              │ WS → Multica Server
                                              │ exec → CLI
```

#### 组件

| 组件 | 技术选型 | 职责 |
|------|----------|------|
| Browser Extension | Manifest V3, TypeScript | UI 入口：检测 host 是否安装、显示连接状态、一键启动 |
| Companion Host binary | Go，复用 `server/internal/daemon` 包 | `multica companion` 子命令，注册 Native Messaging manifest，启动 daemon，通过 stdio 向扩展报告状态 |
| Native Messaging manifest | 平台自动注册 | Chrome: `~/Library/Application Support/Google/Chrome/NativeMessagingHosts/` 等 |

#### 实现要点

1. **Companion = daemon 的薄壳**：新增 `multica companion install` / `companion start`，复用 daemon 逻辑，只加 Native Messaging protocol handler。
2. **扩展不做业务逻辑**：只做"连接检测 + 状态展示 + 启动指令"。所有任务执行、runtime 注册、心跳都走已有 daemon 路径。
3. **安全边界**：Native Messaging manifest 限制 `allowed_origins` 为扩展 ID；companion 二进制只接受扩展的消息，不暴露 HTTP 端口。
4. **降级策略**：扩展检测不到 companion → 提示下载安装命令（回退到 L1 路径）。

**范围估计**：Go 侧 ~2 周，扩展 ~2 周，集成测试 ~1 周。可以后置——L1 已满足技术用户。

---

### 3.3 L3 — Cloud Runtime（远端云端 CLI）

**目标**：纯浏览器用户零本地安装——CLI 跑在云端 VM / 容器里。

#### 两种 Cloud 模式

| 模式 | 描述 | 谁管理 VM | 成本 |
|------|------|-----------|------|
| **BYO-Cloud**（用户自带） | 用户提供 EC2/GCP/DigitalOcean VM，装 daemon | 用户 | 用户自付 VM 费用 |
| **Managed Cloud** | Multica 托管 ephemeral 容器，按需创建 | Multica | 按用量计费 |

#### BYO-Cloud 设计

```
用户在云端 VM 上：
  $ multica setup --cloud
  # daemon 注册 runtime_mode="cloud"
  # 标记 machine_label = "my-aws-vm"
```

- **Daemon 代码完全复用**：CLI daemon 本身不区分本地/远端，只是 `runtime_mode` 字段不同。
- **新增**：`--cloud` flag 让 daemon 在注册时设置 `runtime_mode = 'cloud'`，前端据此分组到 "Cloud" section。
- **安全**：daemon 在 VM 上以最小权限运行，建议容器化（`docker run multica/daemon`），文档提供 Docker Compose 模板。

#### Managed Cloud 设计（核心增量）

```
┌──────────────┐    POST /runtimes/cloud/create     ┌────────────────┐
│  Web GUI     │──────────────────────────────────► │ Multica Server  │
│  (浏览器)    │                                     │                 │
└──────────────┘                                     │  Cloud Runtime  │
                                                     │  Supervisor     │
                                                     └───────┬────────┘
                                                             │ 创建容器
                                                     ┌───────▼────────┐
                                                     │  Container (e.g.│
                                                     │  Firecracker /  │
                                                     │  Docker / VM)   │
                                                     │  预装 codex +   │
                                                     │  claude + tools │
                                                     │  运行 daemon    │
                                                     └────────────────┘
```

| 组件 | 职责 |
|------|------|
| Cloud Runtime Supervisor (server) | API endpoint：创建/销毁/列出 cloud runtime 实例；调度容器生命周期 |
| Container Image | 预装常用 CLI（codex, claude, git, node, python），运行 daemon entrypoint |
| Billing | 按容器运行时长计费，使用已有 usage tracking 扩展 |
| Lifecycle | 按需创建（用户分配任务时启动），空闲自动销毁（如 15min idle，复用 warm pool TTL 思路） |

**范围估计**：Supervisor ~3 周，容器镜像 ~1 周，Billing 集成 ~2 周，前端 ~1 周。总计 6-8 周。

---

## 4. Web UI 变更

### 4.1 Onboarding (`step-platform-fork.tsx`)

**激活 Cloud 卡片**：

```tsx
// Before
<MikaRuntimeChoice mode="cloud" badge="Coming soon" disabled />

// After
<MikaRuntimeChoice
  mode="cloud"
  onClick={() => navigate(`/onboarding/cloud-setup?wsId=${wsId}`)}
/>
```

新路由 `/onboarding/cloud-setup`：
1. 选模式：Managed Cloud（默认推荐）或 BYO-Cloud（自定义 VM）
2. 选 CLI：codex / claude / cursor…（多选，决定容器镜像）
3. 确认 → 创建 cloud runtime → 回到 runtime picker

### 4.2 Runtime Machines 页 (`packages/views/runtimes/`)

`RuntimeMachineSection` 已有 `"cloud"` 分组：
- Cloud runtime 显示 region、container size、当前状态（running / idle / stopped）
- 操作：启动 / 停止 / 销毁（managed）或连接指导（BYO）

### 4.3 Agent / Issue 创建

创建 Agent 或发起任务时的 runtime picker：
- 已有 runtime 列表无变化（cloud runtime 出现在可用列表中）
- 如果 workspace 无在线 runtime → 建议"启动一个 cloud runtime"而非"下载桌面版"

---

## 5. Server 端变更

| 区域 | 变更 |
|------|------|
| `AgentRuntime` 模型 | `runtime_mode = 'cloud'` 已存在于 DB enum；可能新增 `cloud_provider`, `cloud_region`, `container_id` 字段（仅 managed 需要） |
| Cloud Supervisor | 新内部服务（可独立二进制或 server 内嵌模块），管理容器创建/销毁/健康检查 |
| Billing / Usage | Cloud 容器按小时计费，复用 `task_usage_hourly` 聚合 |
| WS 路由 | 无变化——cloud daemon 与本地 daemon 使用相同的 WS 协议 |
| 安全 | Managed container 隔离用户 API key：daemon 在容器内通过 server proxy 调用 CLI，用户 key 不落盘容器文件系统（用 ephemeral env injection） |

---

## 6. 安全与隐私考量

| 关注点 | 缓解 |
|--------|------|
| 用户 API key 泄露到云端 | Managed 模式：daemon 在容器内不持久化 key，任务结束销毁容器；key 通过 ephemeral env 注入。BYO 模式：用户自管，文档提醒风险 |
| 代码仓库访问 | Cloud daemon 复用已有 repo clone 权限模型；managed container 有 workspace-scoped token |
| 容器逃逸 | Managed 用 gVisor / Firecracker microVM；BYO 用 Docker 默认隔离 |
| 跨用户隔离 | 每个 cloud runtime 实例属于单一 workspace，不共享 |

---

## 7. 实施路径（建议优先级）

| 阶段 | 内容 | 依赖 | 预计周期 |
|------|------|------|----------|
| **P0** | L1 引导优化（Web UI 调整 + docs） | 无 | 1 周 |
| **P1** | L3 BYO-Cloud（`--cloud` flag + docs + Docker 镜像） | 无 | 1-2 周 |
| **P2** | L3 Managed Cloud supervisor + 容器镜像 + billing | P1 完成后 | 4-6 周 |
| **P3** | L2 Browser Extension + Companion | 可并行或后置 | 3-4 周 |

**P0 + P1 合计 ~3 周**即可让 Web 用户通过"装 CLI"或"自己的云 VM"两条路径使用 CLI，无需桌面版。P2 完成后实现纯浏览器零安装。

---

## 8. 关键决策待确认

| # | 问题 | 选项 A（推荐） | 选项 B |
|---|------|---------------|--------|
| 1 | Managed Cloud 容器技术 | Docker + gVisor | Firecracker microVM |
| 2 | Cloud runtime 计费模型 | 按容器运行小时 | 按任务次数 |
| 3 | Browser Companion 是否必要 | 可后置，CLI 路径已覆盖大多数场景 | 优先做，扩大用户面 |
| 4 | Cloud daemon 镜像预装范围 | codex + claude + git + node（最小集） | 全部支持的 CLI（大镜像） |
