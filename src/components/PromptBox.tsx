"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";

export const EXAMPLE_PROMPTS = [
  "When $BRIK volume crosses $25k, post a message to the feed.",
  "When a coin reaches 250 holders, create an agent that posts a community update.",
  "When someone buys more than $5k, raise an alert and create a follow-up task.",
];

/** The hero prompt: hands the sentence to the builder page, which asks the server for bricks. */
export function PromptBox() {
  const router = useRouter();
  const [prompt, setPrompt] = useState("");
  const go = (text: string) => {
    if (text.trim()) router.push(`/build?prompt=${encodeURIComponent(text.trim())}`);
  };

  return (
    <div className="mx-auto w-full max-w-2xl text-left">
      <form
        className="card overflow-hidden"
        onSubmit={(event) => {
          event.preventDefault();
          go(prompt);
        }}
      >
        <label htmlFor="hero-prompt" className="flex flex-col gap-x-2 gap-y-0.5 border-b border-rule bg-cream px-4 py-2 text-sm font-bold sm:flex-row sm:items-center">
          Ask the builder
          <span className="font-semibold text-muted">What should your program do?</span>
        </label>
        <div className="flex flex-col gap-3 p-3 sm:flex-row sm:items-end">
          <textarea
            id="hero-prompt"
            rows={2}
            maxLength={1000}
            value={prompt}
            onChange={(event) => setPrompt(event.target.value)}
            placeholder={EXAMPLE_PROMPTS[0]}
            className="min-h-[3.2rem] flex-1 resize-none bg-transparent px-1 text-[1.05rem] font-semibold outline-none placeholder:text-[#5f6b8f]"
          />
          <button type="submit" className="btn btn-primary" disabled={!prompt.trim()}>
            Build it →
          </button>
        </div>
      </form>

      <p className="eyebrow mt-5">Try one</p>
      <div className="mt-2 flex flex-col items-start gap-2">
        {EXAMPLE_PROMPTS.map((example) => (
          <button key={example} type="button" className="pill text-left hover:bg-cream" onClick={() => go(example)}>
            {example}
          </button>
        ))}
      </div>
    </div>
  );
}
