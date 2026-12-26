import { useParams } from "react-router-dom";
import {
  PluginWorkspaceIndex as SharedPluginWorkspaceIndex,
  PluginWorkspacePage as SharedPluginWorkspacePage,
} from "@multica/views/plugins";

export function PluginWorkspaceIndex() {
  return <SharedPluginWorkspaceIndex />;
}

export function PluginWorkspacePage() {
  const { installationId, surfaceKey } = useParams<{
    installationId: string;
    surfaceKey: string;
  }>();
  if (!installationId || !surfaceKey) return null;
  return (
    <SharedPluginWorkspacePage
      installationId={installationId}
      surfaceKey={surfaceKey}
    />
  );
}
