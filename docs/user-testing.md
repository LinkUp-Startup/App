# User testing (#319)

At least 5 real users plan and follow a night with LinkUp, then fill in a short form. We fix what they find (#322)
and write the results in the Sprint 3 documentation (#323).

## Setup

- **App:** the Android APK from the latest `preview` build (see [production.md](production.md)), or Expo Go on
  iPhone. Both use the production API at `https://linkup-api.th7bo.dev`.
- **Accounts:** testers register their own account in the app. Premium is in Stripe test mode: pay with
  `4242 4242 4242 4242`, any future date and any CVC. No real money is charged.
- **Who:** at least 5 people who did not build LinkUp, ideally students in Lleida who go out. At least one session is
  a group of 2 or more, so the group features get tested.
- **Observer:** one of us sits next to the tester, does not help unless they are stuck for more than a minute, and
  writes down where they hesitate (see the observer sheet below).
- **Time:** about 20 minutes for the tasks and 5 minutes for the form. Task 8 happens the day after the night.

## Tasks

Read each task out loud. Don't say which button to press.

| #   | Task                                                                                       | What we watch                                                            |
| --- | ------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------ |
| 1   | Create an account and set what you usually like (budget, activities).                      | Registration and default preferences are clear.                          |
| 2   | Plan a night out for tonight in Lleida: your budget, how many people, what you want to do. | The form is understandable; plans arrive within the wait time.           |
| 3   | Pick the plan you like most. Find out when the second stop closes and how to get there.    | They find the venue details (tap a stop) and the map/directions.         |
| 4   | You don't like one of the places. Change it for another one.                               | Swap is found and the result makes sense.                                |
| 5   | Save the plan and send it to a friend.                                                     | Save and share link work; the website opens the shared plan.             |
| 6   | (Group) Make a group with a friend, plan a night together and vote on a plan.              | Group creation, answers and voting.                                      |
| 7   | It's the evening of the plan: open it and follow it.                                       | Tonight mode shows the current and next stop, the countdown and the map. |
| 8   | The next day: rate the places you went to.                                                 | The rating reminder arrives and rating is quick.                         |
| 9   | (Optional) Upgrade to Premium with the test card and try an advanced filter.               | Checkout and premium features work end to end; ads disappear.            |

## Feedback form

Ready to paste into a Google Form. Answers are anonymous; only the tester number links them to the observer notes.

**About you**

1. Tester number (given by the observer)
2. Age: under 18 / 18–24 / 25–34 / 35+
3. How often do you go out at night? Weekly or more / A few times a month / Less often
4. Phone: Android / iPhone

**Using LinkUp** (1 = strongly disagree, 5 = strongly agree)

5. Planning a night with LinkUp was easy.
6. The plans LinkUp suggested fit what I asked for (budget, activities, time).
7. I would trust the prices and opening hours shown.
8. It was clear how to see the details of a place and how to get there.
9. Changing a stop (Swap) did what I expected.
10. Following the night in Tonight mode was useful.
11. The app looks good and feels finished.
12. I would use LinkUp to plan a real night out.

**Overall**

13. How likely are you to recommend LinkUp to a friend? (0–10)
14. Would you pay €3.99 for a month of Premium (no ads, advanced filters)? Yes / Maybe / No
15. What did you like most?
16. What was confusing, slow or broken?
17. What is missing that would make you use it?

## Observer sheet

One line per problem. Severity: **blocker** (could not finish the task), **major** (finished, but with help or a long
hesitation), **minor** (small annoyance or text).

| Tester | Task | What happened                               | Severity | Issue |
| ------ | ---- | ------------------------------------------- | -------- | ----- |
| T1     | 4    | Looked for "Swap" in the venue sheet first. | minor    | #…    |

Every blocker and major problem gets a GitHub issue under #322. Minor ones are grouped into one issue.

## Results (#323)

Filled in after the sessions:

- number of testers, when and how (APK, Expo Go, group or alone);
- the average score per statement (questions 5–12) and the recommend score (question 13);
- the problems found, by severity, with the issue that fixed each one;
- what we decided not to change, and why.
