import { scopeProjectRef } from "@t3tools/client-runtime/environment";
import type { EnvironmentProject } from "@t3tools/client-runtime/state/shell";
import {
  isDelegationTargetAllowed,
  PROVIDER_DISPLAY_NAMES,
  type ProviderInstanceId,
  type ServerProvider,
  type ServerSettings,
} from "@t3tools/contracts";
import { useGT } from "gt-react";
import { type FormEvent, useId, useState } from "react";

import { useComposerDraftStore } from "~/composerDraftStore";
import { useNewThreadHandler } from "~/hooks/useHandleNewThread";
import { getOnboardingProviderState } from "~/onboarding/providerReadiness.logic";
import { getDefaultProviderInstanceModel } from "~/providerInstances";
import { ProviderInstanceIcon } from "../chat/ProviderInstanceIcon";
import { Button } from "../ui/button";
import { Checkbox } from "../ui/checkbox";
import { Label } from "../ui/label";
import { Select, SelectItem, SelectPopup, SelectTrigger, SelectValue } from "../ui/select";
import { Textarea } from "../ui/textarea";
import { teamPrompt } from "./ProjectsPage.logic";

const nameOf = (provider: ServerProvider) =>
  provider.displayName ?? PROVIDER_DISPLAY_NAMES[provider.driver] ?? provider.driver;

/** Opens a chat in which one account leads the others on a shared goal. */
export function TeamForm({
  project,
  providers,
  settings,
}: {
  readonly project: EnvironmentProject;
  readonly providers: ReadonlyArray<ServerProvider>;
  readonly settings: ServerSettings;
}) {
  const gt = useGT();
  const id = useId();
  const openThread = useNewThreadHandler();
  const [goal, setGoal] = useState("");
  const [leadId, setLeadId] = useState<ProviderInstanceId | null>(null);
  const [left, setLeft] = useState<ReadonlySet<ProviderInstanceId>>(new Set());
  const ready = providers.filter((provider) => getOnboardingProviderState(provider) === "ready");
  const lead = ready.find((provider) => provider.instanceId === leadId) ?? ready[0];

  if (lead === undefined) {
    return (
      <p className="text-sm text-muted-foreground">
        {gt("Sign in to an account under Agents and accounts to start a team.")}
      </p>
    );
  }

  const others = ready.filter((provider) => provider.instanceId !== lead.instanceId);
  const mayJoin = (provider: ServerProvider) =>
    isDelegationTargetAllowed(settings, lead.instanceId, provider.instanceId);
  const helpers = others.filter((entry) => mayJoin(entry) && !left.has(entry.instanceId));

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (goal.trim().length === 0) return;
    const account = (provider: ServerProvider) => ({
      instanceId: provider.instanceId,
      name: nameOf(provider),
    });
    const draft = await openThread(scopeProjectRef(project.environmentId, project.id), {
      prompt: teamPrompt({ goal, lead: account(lead), helpers: helpers.map(account) }),
    });
    const model = getDefaultProviderInstanceModel(providers, lead.instanceId);
    if (draft === null || model === undefined) return;
    useComposerDraftStore
      .getState()
      .setModelSelection(draft.draftId, { instanceId: lead.instanceId, model }, { explicit: true });
  };

  return (
    <form className="flex flex-col gap-4" onSubmit={(event) => void submit(event)}>
      <div className="flex flex-col gap-2">
        <Label htmlFor={`${id}-goal`}>{gt("What should the team do?")}</Label>
        <Textarea
          id={`${id}-goal`}
          rows={3}
          value={goal}
          placeholder={gt("Add a shop page, connect payments and test both on a phone")}
          onChange={(event) => setGoal(event.target.value)}
        />
      </div>
      <div className="flex flex-col gap-2">
        <Label id={`${id}-lead`}>{gt("Who leads?")}</Label>
        <Select
          value={lead.instanceId}
          onValueChange={(value) =>
            setLeadId(ready.find((provider) => provider.instanceId === value)?.instanceId ?? null)
          }
        >
          <SelectTrigger aria-labelledby={`${id}-lead`}>
            <SelectValue>{nameOf(lead)}</SelectValue>
          </SelectTrigger>
          <SelectPopup align="start" alignItemWithTrigger={false}>
            {ready.map((provider) => (
              <SelectItem key={provider.instanceId} value={provider.instanceId}>
                {nameOf(provider)}
              </SelectItem>
            ))}
          </SelectPopup>
        </Select>
      </div>
      <fieldset className="flex flex-col gap-2">
        <legend className="mb-2 text-sm font-medium">{gt("Who helps?")}</legend>
        {others.length === 0 ? (
          <p className="text-sm text-muted-foreground">
            {gt(
              "Only one account is ready, so the lead starts more agents on the same account. Add accounts under Agents and accounts.",
            )}
          </p>
        ) : null}
        {others.map((provider) => (
          <label
            key={provider.instanceId}
            className="flex min-w-0 cursor-pointer items-center gap-2 text-sm"
          >
            <Checkbox
              checked={helpers.includes(provider)}
              disabled={!mayJoin(provider)}
              onCheckedChange={(checked) =>
                setLeft((current) => {
                  const next = new Set(current);
                  if (checked) next.delete(provider.instanceId);
                  else next.add(provider.instanceId);
                  return next;
                })
              }
            />
            <ProviderInstanceIcon
              driverKind={provider.driver}
              displayName={nameOf(provider)}
              accentColor={provider.accentColor}
              className="size-5 shrink-0"
            />
            <span className="min-w-0 truncate">
              {mayJoin(provider)
                ? nameOf(provider)
                : gt("{account} (not allowed in the lead account's settings)", {
                    account: nameOf(provider),
                  })}
            </span>
          </label>
        ))}
      </fieldset>
      <div className="flex flex-wrap items-center gap-3">
        <Button type="submit" disabled={goal.trim().length === 0}>
          {gt("Continue")}
        </Button>
        <p className="min-w-0 flex-1 basis-56 text-sm text-muted-foreground">
          {gt("Next, check the message and send it. A team uses the plan of every account in it.")}
        </p>
      </div>
    </form>
  );
}
