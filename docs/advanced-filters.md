# Advanced filters (issue #304)

Premium users can narrow plan generation to venues that match price level, indoor or outdoor, dietary options and
wheelchair access (#302). The venue details come from [venue-details.md](venue-details.md). The plan form is #305.

## Request

An optional `filters` object in the plan preferences (`POST /api/plans/generate` and
`POST /api/groups/{id}/plans/generate`):

```json
"filters": {
  "maxPriceLevel": 2,
  "setting": "outdoor",
  "vegetarian": true,
  "vegan": false,
  "glutenFree": false,
  "wheelchairAccessible": true
}
```

Every field is optional. A request without `filters`, or with every filter off, is planned exactly as before and doesn't
need premium.

## Rules

A venue is used only when it's **known** to match. A detail no source states (`null`) never matches, so every plan
respects the filters.

| Filter | A venue matches when |
| --- | --- |
| `maxPriceLevel` (1–4) | its price level is set and at most this. |
| `setting: "indoor"` | it's `Indoor` or `IndoorAndOutdoor`. |
| `setting: "outdoor"` | it's `Outdoor` or `IndoorAndOutdoor` (for example, a terrace). |
| `vegetarian`, `vegan`, `glutenFree` | it offers that diet. This only applies to places where you eat: restaurants, bar-restaurants, cafés, bakeries and ice cream shops. Bars, pubs, clubs, museums, the library and the market aren't left out for having no menu. |
| `wheelchairAccessible` | it's known to be wheelchair accessible. This applies to every kind of venue. |

The filters combine: a venue must pass every one that's on. When too few venues are left, the usual 422 is returned,
and its `suggestion` starts with "Try turning off some advanced filters."

## Premium only

With any filter on, the request needs a premium account (`PremiumUntil` in the future):

| Who | Response |
| --- | --- |
| Not logged in | 401, "Log in with a premium account to use advanced filters." |
| Free account, or premium that has run out | 403, explains that it's part of premium |
| Premium | the plans, filtered |

Both errors are problem details with `"code": "premium_required"` and the title "Advanced filters are a premium
feature.", so the app can offer premium. For group plans, the member who asks for the plans must be premium. The check
runs before any venue filtering or AI call.

## Not covered

Swapping a stop (`/api/plans/swap-options`) doesn't take filters yet. A swapped-in venue can therefore break the filters
used for the original plan.
