import { useGT } from "gt-react";

import { isElectron } from "~/env";
import { useEnvironments, usePrimaryEnvironmentId } from "../../state/environments";
import { ScrollArea } from "../ui/scroll-area";
import { SidebarInset } from "../ui/sidebar";
import { WorkspaceBreadcrumb, WorkspaceBreadcrumbItem } from "../WorkspaceBreadcrumb";
import { WorkspacePageHeader } from "../WorkspacePageHeader";
import { AgentsSection } from "./WelcomePage";

/** The welcome page's agent constellation on its own, reached from the model picker's +. */
export function AgentAccountsPage() {
  const gt = useGT();
  const environmentId = usePrimaryEnvironmentId();
  const { environments } = useEnvironments();
  const label =
    environments.find((environment) => environment.environmentId === environmentId)?.label ??
    gt("this computer");

  return (
    <SidebarInset className="h-dvh min-h-0 overflow-hidden overscroll-y-none">
      <div className="flex min-h-0 flex-1 flex-col bg-background">
        <WorkspacePageHeader electron={isElectron} className="relative bg-background">
          <WorkspaceBreadcrumb ariaLabel={gt("Agents and accounts breadcrumb")}>
            <WorkspaceBreadcrumbItem current>
              <h1 className="truncate">{gt("Agents and accounts")}</h1>
            </WorkspaceBreadcrumbItem>
          </WorkspaceBreadcrumb>
        </WorkspacePageHeader>
        <ScrollArea className="min-h-0 flex-1">
          <div className="mx-auto w-full max-w-3xl px-6 pb-8 motion-safe:animate-step-in">
            {environmentId === null ? (
              <p className="py-6 text-sm text-muted-foreground">
                {gt("Connect to a computer to set up agents.")}
              </p>
            ) : (
              <AgentsSection
                environmentId={environmentId}
                label={label}
                isPrimary={false}
                onImportSourceEnabled={() => {}}
              />
            )}
          </div>
        </ScrollArea>
      </div>
    </SidebarInset>
  );
}
