# AI prompt version and cost check

How much the AI costs per generation and per plan, how each prompt version compares with the one before it, and how to check it again after a change (#362).

## What the API logs

Every request to the AI logs its tokens and cost, as before. Every generation now also logs one line that adds up all its requests, retries included:

```
Plan generation (plans-v8, Cheaper) cost: 1 request(s), 4018 input + 754 output tokens, ~$0.00078 for 2 plan(s), ~$0.00039 and 2386 tokens per plan
```

- The first part is the prompt version and the change the person asked for (`none` for a normal generation, otherwise `LessWalking`, `Cheaper` or `Different`).
- `request(s)` is more than 1 when the first answer had fewer than 2 usable plans and the AI was asked again.
- The cost uses the list prices in `Ai:InputPricePerMillionTokens` and `Ai:OutputPricePerMillionTokens` (input $0.10, output $0.50 per million tokens).
- The cost per plan is the cost of the whole generation divided by the plans that came back. A generation that fails is still logged, with 0 plans.

## The Sprint 0 estimate

`docs/Sprint0_Planning.md` estimates about 3,000 input and 800 output tokens, which is about $0.0007 per generation. A generation returns 2 or 3 plans, so that is about $0.00023 to $0.00035 per plan.

## Prompt versions

| Version | What changed |
| --- | --- |
| plans-v6 | The prompt before the tweak buttons (#361). |
| plans-v7 | Added the rules for less walking, cheaper, something different and the venues already seen. They were sent with every request. |
| plans-v8 | The tweak rules are only sent when the person asked for a change, and only the rules for that change. Tweak requests also ask for the closest plans when the targets cannot be met, instead of an empty answer. |

## Measured cost

Measured with the real model (`gpt-6-luna`, low reasoning) on 20 December 2026. Normal generations are the average of three requests (three activities for two people, two activities for three people, one activity for one person), sent several times to each version. Samples are small and the venues the AI sees are picked at random, so differences of a few percent are noise.

| Version | Input tokens | Output tokens | Cost per generation | Plans | Cost per plan | Tokens per plan |
| --- | --- | --- | --- | --- | --- | --- |
| plans-v6 | 3,786 | 485 | $0.00062 | 2.6 | $0.00025 | 1,727 |
| plans-v7 | 4,411 | 612 | $0.00075 | 2.8 | $0.00029 | 1,928 |
| plans-v8 | 3,802 | 471 | $0.00062 | 2.5 | $0.00026 | 1,785 |

v7 cost about 21 percent more per generation than v6, because the tweak rules were part of every request. v8 is back to the cost of v6 and under the Sprint 0 estimate of $0.0007.

Changed plans (three activities for two people, budget 300, with the plans on screen costing about 29 and walking about 1.1 km), 5 requests each on plans-v8:

| Change | Cost per generation | Cost per plan | Requests |
| --- | --- | --- | --- |
| Cheaper | $0.00100 | $0.00048 | 1 in four runs, 2 in one run |
| Less walking | $0.00116 | $0.00074 | 1 in four runs, 2 in one run |
| Something different | $0.00082 | $0.00034 | 1 (two runs) |

Changed plans cost more than the estimate, about 1.1 to 1.7 times per generation. They send targets and coordinates and the model thinks longer, and sometimes the first answer is not usable and the AI is asked again. Before the last prompt line, Cheaper needed two requests in every run (about $0.0014); asking for the closest plans instead of an empty answer brought that down.

To keep this in check, every change costs a change token (see below).

## Change tokens

Every account gets change tokens each month to change its plans (less walking, cheaper or something different). A free account gets 1 and a premium account gets 15. At about $0.001 per change, the most a premium account can cost in changes is about $0.015 to $0.02 a month.

- A change takes one token. The API refuses a change at zero with 403 and `feature: "plan_tweak"`: `code: "premium_required"` for a free account, `code: "change_tokens_used_up"` for a premium account.
- Tokens come back at the start of each month, Lleida time. What is stored is how many were spent and in which month, so the balance is the allowance of the account right now minus that. Going premium in the middle of a month adds the difference, and premium running out goes back to the free amount.
- A token is taken with one database statement that checks the balance, so two requests at the same moment cannot spend the last one twice.
- A change that fails (no venues, the AI unavailable) gives the token back. A change that found nothing better still cost an AI request, so it keeps the token spent.
- The balance is `changeTokensLeft` on the user the API returns, and the app shows it under the plans.
- A guest has no account to keep tokens. The first change of a set of plans is free and the app counts them as `tweaksUsed`. The API answers 401 with `code: "premium_required"` from the second one. That count comes from the app, so it limits what the app offers. Someone calling the API directly can send a lower number.

## Checking a new prompt

1. Bump `PlanPrompt.Version` whenever the instructions, the input shape or the schema change.
2. Start the API with the real AI key and send the same requests to the old and the new version (the old one from a checkout of the previous commit), several times each, a few seconds apart so the rate limit does not answer 429.
3. Compare the `cost:` lines. The numbers to watch are input tokens, requests per generation and cost per plan.
4. Keep a normal generation at or under $0.0007.
