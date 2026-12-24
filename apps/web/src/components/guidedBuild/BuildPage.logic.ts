export type BuildKind = "website" | "app" | "3d" | "other";

const KIND_GUIDANCE: Record<BuildKind, string> = {
  website:
    "This is a website. Give it a clear page structure, real copy written for this business instead of filler text, a page title and description for search engines, and a preview image for sharing.",
  app: "This is a web app that people use to get something done. Decide what must be saved, who may see or change it, and what each screen shows when it is empty, loading or failing. Save data for real. If it needs accounts or an online database, ask me before you choose a service.",
  "3d": "This is a 3D experience in the browser. Before modelling, list what my photos and answers show and what you would have to guess, and ask me for the photos, plans or measurements that would change the result most. Build to a consistent real-world scale, with believable materials and light. Let people move around with mouse, keyboard and touch, show a loading screen, and keep it smooth on an ordinary phone.",
  other: "Choose the form that suits the idea best, and tell me in one sentence why.",
};

/** The first message of a guided build. It goes to the agent, so it stays in English. */
export function buildPrompt(input: { readonly kind: BuildKind; readonly idea: string }): string {
  // oxlint-disable-next-line t3code/no-untranslated-copy -- goes to the agent
  return `Build this for me, from this empty project to something I could show to real people:

${input.idea.trim()}

${KIND_GUIDANCE[input.kind]}

I may not know how to code, so use plain words and make the technical choices yourself.

1. Ask first. Ask me up to five short questions, only about things that would change the result, such as who it is for, what they must be able to do, the style, and any logo, photos or text I have. Suggest an answer for each. Then wait for me.
2. Show me the look. Make three clearly different designs of the most important screen that I can open and compare, then wait for me to choose. Avoid the generic look of AI-made pages.
3. Build it completely. Use any installed skills that fit this work. No filler text, dead buttons or unfinished pages. Never invent facts, reviews, prices or contact details: ask me, or mark clearly what I must fill in.
4. Check it like a person would. Open it in the built-in browser at phone and computer size and try every main action. Check for errors, broken links, slow loading, unreadable text, keyboard use, and private keys in the code. Fix what you find and check again.
5. Criticise it once before I see it. Go through the whole result slowly from start to end, at phone and computer size, and take screenshots, also of the moments between the main screens. Look at them as a strict art director who did not make this. Look for empty or dull stretches, text that overlaps or is hard to read, parts that look like a template, slow or jerky movement, and an ending weaker than the start. List the weakest points, fix the ones that matter most, and compare new screenshots with the old ones.
6. Finish by showing me screenshots, how to open it, what you checked, and what is still missing or guessed.

Save your work with a Git commit after each step so that we can go back. Do not put anything online or use anything that costs money without asking me first.`;
}

/** The request behind "Put it online". It goes to the agent, so it stays in English. */
export const PUBLISH_PROMPT = `Help me put this project online. I may not know how to code, so use plain words and do the technical part yourself.

1. Check it first. Make the version that visitors would get and make sure that it works. Look for private keys or passwords in the code and in the Git history, and for data that strangers could read or change. Fix problems before you continue, and tell me about any that you cannot fix.
2. Suggest where to host it. Use Vercel unless something else clearly fits better, and Supabase if it needs an online database or accounts. Tell me what it costs.
3. See which accounts you can use on this computer, for example through connected apps or command-line tools. Tell me the exact account or team name for each service. If several fit, ask me which one to use. If I am not signed in, tell me the one thing to do. Never ask me to paste a password or key into the chat.
4. Before you create or change anything online, tell me the account, the project name, whether it will be public, and the cost. Then wait for my yes. Keep the code repository private unless I say otherwise.
5. If the host builds from a Git repository, sign the commits you make for this in this project only (never for the whole computer) as the account that owns the hosting project, with that account's private noreply address. Vercel's free plan blocks builds of a private repository when somebody else signed the commit. Do not rewrite older commits.
6. Put it online, open the public address in the browser, and try the main thing it should do there. Give me the link, show me a screenshot, and tell me how to publish a change and how to take it down.`;

/** Whether a project lives where the app creates new ones, rather than being a folder someone added. */
export function isProjectStartedHere(
  workspaceRoot: string | undefined,
  newProjectsRoot: string | undefined,
): boolean {
  if (!workspaceRoot || !newProjectsRoot) return false;
  const clean = (path: string) => path.replaceAll("\\", "/").replace(/\/+$/, "");
  return clean(workspaceRoot).startsWith(`${clean(newProjectsRoot)}/`);
}
