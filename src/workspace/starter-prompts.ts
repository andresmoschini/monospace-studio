export interface StarterPrompt {
  label: string;
  prompt: string;
}

export const STARTER_PROMPTS: readonly StarterPrompt[] = [
  {
    label: "Service flow",
    prompt: "A client box that sends requests to an API box, which queries a database below it",
  },
  {
    label: "OAuth2 sequence",
    prompt:
      "An OAuth2 sequence diagram with Browser, App, and Auth Server lifelines connected by arrows: Browser sends login to App, App requests authorization from Auth Server, Auth Server returns a token to App, and App replies to Browser",
  },
  {
    label: "Team tree",
    prompt: "An org tree with a CEO box connected to two team boxes below it",
  },
  {
    label: "Login form",
    prompt:
      "A login form wireframe inside an outer frame with a Sign In header at the top, stacked Email and Password input fields (wide light-border boxes), and two buttons side by side at the bottom: a heavy-border Sign In button and a light-border Cancel button",
  },
];
