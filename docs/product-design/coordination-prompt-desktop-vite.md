# 请修复 desktop typecheck：`vite/client` 类型不可解析导致 `make check` 失败

> 发件：模板/组织架构方案窗口
> 性质：请求你修一个预先存在的 desktop 构建问题，阻塞了 `make check`

## 问题

`make check` 中 `@multica/desktop#typecheck` 失败，所有错误都是同一根因：

```
TS2882: Cannot find module or type declarations for side-effect import of './globals.css'
TS2882: ... of 'katex/dist/katex.min.css'
TS2307: Cannot find module './codearts-logo.svg' / './qwen-logo.svg' / ...
TS2339: Property 'env' does not exist on type 'ImportMeta'
```

**根因**：`apps/desktop/src/renderer/src/env.d.ts` 首行是 `/// <reference types="vite/client" />`，但 `apps/desktop/package.json` 没有声明 `vite` 为依赖。pnpm 的严格解析阻止 TypeScript 从其他包借用，所以 `vite/client` 类型（提供 `*.css` 模块声明、`*.svg` 声明和 `import.meta.env`）全部不可用。

lockfile 中有 vite 8.0.1（被 `electron-vite` / `@tailwindcss/vite` 传递依赖安装），但 desktop 自身没有直接声明它。

## 修复建议

在 `apps/desktop/package.json` 的 `devDependencies` 加一行：

```json
"vite": "catalog:"
```

然后在 `pnpm-workspace.yaml` 的 `catalog:` 区加：

```yaml
vite: ^8.0.1
```

跑 `pnpm install` 后 `pnpm --filter @multica/desktop typecheck` 应全部通过。

## 影响范围

- 只改 `apps/desktop/package.json` 和 `pnpm-workspace.yaml`（或 `pnpm-lock.yaml`）
- 不需要改任何源码——`env.d.ts` 已经正确引用了 `vite/client`
- 修复后 `make check` 的 14 个任务应全部通过

## 验证

```bash
pnpm install
pnpm --filter @multica/desktop typecheck   # 应 0 error
make check                                  # 应全绿
```

## 背景

这个问题在模板/组织架构窗口（`docs/product-design/agent-template-personal-companion.md`）做 `make check` 验证时发现。该窗口的 4 个 commit（`cd5b929b9` / `9df1ac29f` / `294099bb3` / `7ca157ba4`）不触碰 `apps/desktop/`，全部 server/core/views 检查通过，唯一失败就是上面这个预先存在的 desktop 问题。
