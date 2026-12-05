import { WorkbenchesPage as SharedWorkbenchesPage } from "@multica/views/workbenches";
import { WorkbenchDetailPage as SharedWorkbenchDetailPage } from "@multica/views/workbenches";
import { useParams } from "react-router-dom";

export function WorkbenchesPage() {
  return <SharedWorkbenchesPage />;
}

export function WorkbenchDetailPage() {
  const { workbenchId } = useParams();
  return <SharedWorkbenchDetailPage workbenchId={workbenchId ?? ""} />;
}
