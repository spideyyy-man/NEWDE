import { useAtomValue } from "@effect/atom-react";
import type { EnvironmentId, GitHubAccount, GitHubSignInPrompt } from "@t3tools/contracts";
import { msg, useGT } from "gt-react";
import {
  CheckIcon,
  CopyIcon,
  ExternalLinkIcon,
  LayersIcon,
  PlusIcon,
  UserXIcon,
} from "lucide-react";
import { type ReactNode, useRef, useState } from "react";

import { useCopyToClipboard } from "~/hooks/useCopyToClipboard";
import { cn } from "~/lib/utils";
import { sourceControlEnvironment } from "~/state/sourceControl";
import { useAtomCommand } from "~/state/use-atom-command";
import { DeviceCode } from "../settings/SourceControlAppSignInSettings";
import {
  AlertDialog,
  AlertDialogClose,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogPopup,
  AlertDialogTitle,
} from "../ui/alert-dialog";
import { Badge } from "../ui/badge";
import { Button } from "../ui/button";
import {
  Dialog,
  DialogDescription,
  DialogHeader,
  DialogPanel,
  DialogPopup,
  DialogTitle,
} from "../ui/dialog";
import { Spinner } from "../ui/spinner";
import { Tooltip, TooltipPopup, TooltipTrigger } from "../ui/tooltip";
import { useGitHubFailure } from "./gitHubFailure";

export function Avatar({
  url,
  name,
  className,
}: {
  readonly url: string | null;
  readonly name: string;
  readonly className?: string;
}) {
  const [failed, setFailed] = useState(false);
  return (
    <span
      aria-hidden
      className={cn(
        "flex size-9 shrink-0 items-center justify-center overflow-hidden rounded-full border bg-muted text-xs font-medium text-muted-foreground",
        className,
      )}
    >
      {url === null || failed ? (
        name.slice(0, 1).toUpperCase()
      ) : (
        <img
          src={url}
          alt=""
          loading="lazy"
          draggable={false}
          className="size-full object-cover"
          onError={() => setFailed(true)}
        />
      )}
    </span>
  );
}

function AccountCard({
  picture,
  title,
  detail,
  badge,
  selected,
  onSelect,
  action,
}: {
  readonly picture: ReactNode;
  readonly title: string;
  readonly detail: string;
  readonly badge?: ReactNode;
  readonly selected: boolean;
  readonly onSelect: () => void;
  readonly action?: ReactNode;
}) {
  return (
    <li
      className={cn(
        "lift relative flex items-center rounded-xl border bg-card text-card-foreground",
        selected && "border-primary bg-primary/6",
      )}
    >
      <button
        type="button"
        aria-pressed={selected}
        className="flex min-w-0 flex-1 cursor-pointer items-center gap-3 rounded-xl px-3 py-2.5 text-start outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset"
        onClick={onSelect}
      >
        {picture}
        <span className="flex min-w-0 flex-1 flex-col">
          <span className="flex min-w-0 items-center gap-1.5 text-sm font-medium">
            <span className="truncate">{title}</span>
            {badge}
          </span>
          <span className="truncate text-xs text-muted-foreground">{detail}</span>
        </span>
      </button>
      {action ? <span className="pe-2">{action}</span> : null}
    </li>
  );
}

type SignInState =
  | { readonly status: "idle" | "starting" }
  | { readonly status: "waiting"; readonly prompt: GitHubSignInPrompt }
  | { readonly status: "failed"; readonly message: string };

/** Adds one more account; the ones already here stay signed in. */
export function AddAccountButton({
  environmentId,
  canSignIn,
  onAdded,
}: {
  readonly environmentId: EnvironmentId;
  readonly canSignIn: boolean;
  readonly onAdded: (login: string | null) => void;
}) {
  const gt = useGT();
  const failure = useGitHubFailure();
  const start = useAtomCommand(sourceControlEnvironment.startGitHubSignIn, {
    reportFailure: false,
  });
  const wait = useAtomCommand(sourceControlEnvironment.waitForGitHubSignIn, {
    reportFailure: false,
  });
  const cancel = useAtomCommand(sourceControlEnvironment.cancelGitHubSignIn, {
    reportFailure: false,
  });
  const allowed = useAtomValue(
    sourceControlEnvironment.startGitHubSignIn.permissionAtom(environmentId),
  );
  const { copyToClipboard, isCopied } = useCopyToClipboard({
    timeout: 1500,
    target: {
      target: "sign-in code",
      unavailableMessage: msg("Clipboard API is unavailable while copying sign-in code."),
      failureMessage: msg("Failed to copy sign-in code to the clipboard."),
    },
  });
  const [open, setOpen] = useState(false);
  const [state, setState] = useState<SignInState>({ status: "idle" });
  // Closing the dialog or trying again makes the answers of an earlier attempt stale.
  const attempt = useRef(0);

  const signIn = async () => {
    const mine = ++attempt.current;
    const current = () => mine === attempt.current;
    setState({ status: "starting" });
    const started = await start({ environmentId, input: {} });
    if (!current()) return;
    if (started._tag === "Failure") {
      const message = failure.command(started);
      setState(message === null ? { status: "idle" } : { status: "failed", message });
      return;
    }
    setState({ status: "waiting", prompt: started.value });
    const finished = await wait({ environmentId, input: {} });
    if (!current()) return;
    if (finished._tag === "Failure") {
      const message = failure.command(finished);
      setState(message === null ? { status: "idle" } : { status: "failed", message });
      return;
    }
    setOpen(false);
    onAdded(finished.value.login);
  };

  const changeOpen = (next: boolean) => {
    setOpen(next);
    if (next) {
      void signIn();
      return;
    }
    attempt.current++;
    void cancel({ environmentId, input: {} });
  };

  return (
    <>
      <Button
        size="sm"
        variant="outline"
        disabled={!allowed || !canSignIn}
        onClick={() => changeOpen(true)}
      >
        <PlusIcon aria-hidden />
        {gt("Add account")}
      </Button>
      <Dialog open={open} onOpenChange={changeOpen}>
        <DialogPopup>
          <DialogHeader>
            <DialogTitle>{gt("Add a GitHub account")}</DialogTitle>
            <DialogDescription>
              {gt("Your other accounts stay signed in, and your pushes keep using the main one.")}
            </DialogDescription>
          </DialogHeader>
          <DialogPanel>
            {state.status === "failed" ? (
              <div className="flex flex-col items-start gap-3 motion-safe:animate-step-in">
                <p role="alert" className="text-sm text-destructive-foreground">
                  {state.message}
                </p>
                <Button size="sm" onClick={() => void signIn()}>
                  {gt("Try again")}
                </Button>
              </div>
            ) : state.status === "waiting" ? (
              <ol className="stagger-in flex flex-col gap-5 text-sm">
                <li className="flex flex-col gap-2">
                  <span>{gt("1. Copy this code.")}</span>
                  <span className="flex items-center gap-2">
                    <DeviceCode code={state.prompt.code} />
                    <Button
                      size="icon-sm"
                      variant="ghost"
                      aria-label={gt("Copy code")}
                      onClick={() => copyToClipboard(state.prompt.code, undefined)}
                    >
                      {isCopied ? <CheckIcon /> : <CopyIcon />}
                    </Button>
                  </span>
                </li>
                <li className="flex flex-col items-start gap-2">
                  <span>
                    {gt(
                      "2. Enter it on GitHub. GitHub adds the account your browser is using, so switch account there first if you need another one.",
                    )}
                  </span>
                  <Button
                    size="sm"
                    render={<a href={state.prompt.url} target="_blank" rel="noreferrer noopener" />}
                    onClick={() => copyToClipboard(state.prompt.code, undefined)}
                  >
                    {gt("Copy code and open GitHub")}
                    <ExternalLinkIcon aria-hidden />
                  </Button>
                </li>
                <li role="status" className="flex items-center gap-2 text-muted-foreground">
                  <Spinner />
                  {gt("Waiting for GitHub. This closes by itself when you are done.")}
                </li>
              </ol>
            ) : (
              <p role="status" className="flex items-center gap-2 text-sm text-muted-foreground">
                <Spinner />
                {gt("Asking GitHub for a code…")}
              </p>
            )}
          </DialogPanel>
        </DialogPopup>
      </Dialog>
    </>
  );
}

function RemoveAccountButton({
  environmentId,
  login,
  onRemoved,
}: {
  readonly environmentId: EnvironmentId;
  readonly login: string;
  readonly onRemoved: () => void;
}) {
  const gt = useGT();
  const failure = useGitHubFailure();
  const signOut = useAtomCommand(sourceControlEnvironment.signOutOfGitHub, {
    reportFailure: false,
  });
  const allowed = useAtomValue(
    sourceControlEnvironment.signOutOfGitHub.permissionAtom(environmentId),
  );
  const [open, setOpen] = useState(false);
  const [removing, setRemoving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const remove = async () => {
    setRemoving(true);
    setError(null);
    const result = await signOut({ environmentId, input: { login } });
    setRemoving(false);
    if (result._tag === "Failure") {
      setError(failure.command(result));
      return;
    }
    setOpen(false);
    onRemoved();
  };

  return (
    <>
      <Tooltip>
        <TooltipTrigger
          render={
            <Button
              size="icon-sm"
              variant="ghost-destructive"
              disabled={!allowed}
              aria-label={gt("Remove {login}", { login })}
              onClick={() => setOpen(true)}
            />
          }
        >
          <UserXIcon />
        </TooltipTrigger>
        <TooltipPopup>{gt("Remove this account")}</TooltipPopup>
      </Tooltip>
      <AlertDialog
        open={open}
        onOpenChange={(next) => {
          if (!removing) setOpen(next);
        }}
      >
        <AlertDialogPopup>
          <AlertDialogHeader>
            <AlertDialogTitle>{gt("Remove {login}?", { login })}</AlertDialogTitle>
            <AlertDialogDescription>
              {gt(
                "This signs {login} out of GitHub's command line on this computer, so other programs that use it lose the account too. Nothing on GitHub is deleted, and you can add it again.",
                { login },
              )}
            </AlertDialogDescription>
            {error === null ? null : (
              <p role="alert" className="text-sm text-destructive-foreground">
                {error}
              </p>
            )}
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogClose render={<Button variant="outline" disabled={removing} />}>
              {gt("Cancel")}
            </AlertDialogClose>
            <Button variant="destructive" disabled={removing} onClick={() => void remove()}>
              {removing ? <Spinner /> : null}
              {gt("Remove")}
            </Button>
          </AlertDialogFooter>
        </AlertDialogPopup>
      </AlertDialog>
    </>
  );
}

/** Everything together first, then each account on its own. */
export function AccountPicker({
  environmentId,
  accounts,
  total,
  selected,
  onSelect,
  onChanged,
}: {
  readonly environmentId: EnvironmentId;
  readonly accounts: readonly GitHubAccount[];
  /** Repositories over all accounts, each counted once. */
  readonly total: number;
  readonly selected: string | null;
  readonly onSelect: (login: string | null) => void;
  readonly onChanged: () => void;
}) {
  const gt = useGT();
  const failure = useGitHubFailure();
  const count = (repositories: number) =>
    gt("{count, plural, one {{count} repository} other {{count} repositories}}", {
      count: repositories,
    });
  return (
    <ul
      aria-label={gt("GitHub accounts")}
      className="stagger-in grid gap-3 sm:grid-cols-2 lg:grid-cols-3"
    >
      <AccountCard
        picture={
          <span className="flex size-9 shrink-0 items-center justify-center rounded-full bg-primary/12 text-primary">
            <LayersIcon aria-hidden className="size-4.5" />
          </span>
        }
        title={gt("All accounts")}
        detail={count(total)}
        selected={selected === null}
        onSelect={() => onSelect(null)}
      />
      {accounts.map((account) => (
        <AccountCard
          key={account.login}
          picture={<Avatar url={account.avatarUrl} name={account.login} />}
          title={account.login}
          detail={
            account.failure === null
              ? count(account.totalRepositories)
              : failure.reason(account.failure)
          }
          badge={
            account.isMain ? (
              <Tooltip>
                <TooltipTrigger render={<Badge size="sm" variant="secondary" />}>
                  {gt("Main", { $context: "the GitHub account that pushes come from" })}
                </TooltipTrigger>
                <TooltipPopup>{gt("Your pushes and pull requests use this account.")}</TooltipPopup>
              </Tooltip>
            ) : null
          }
          selected={selected === account.login}
          onSelect={() => onSelect(account.login)}
          action={
            <RemoveAccountButton
              environmentId={environmentId}
              login={account.login}
              onRemoved={onChanged}
            />
          }
        />
      ))}
    </ul>
  );
}
