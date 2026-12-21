# Venue photos (issue #411)

Every venue can show a photo. The photos come from the Google Places API (New). Google's terms don't allow storing
its pictures, so we store nothing: the server asks Google every time and sends the app on to the picture on Google's
own servers.

## The endpoint

`GET /api/venues/{id}/photo` answers with a redirect (302) to the picture. No sign in is needed. Use the address as
the image source in the app; the image view follows the redirect.

| Status | Meaning |
| --- | --- |
| 302 | `Location` is the picture on Google's servers. Headers: `Cache-Control: public, max-age=3600` and `X-Photo-Credit` with the author name Google gives (URL encoded), when there is one. |
| 404 | No photo: the venue does not exist, Google has none for it, or no Places key is set on this server. The app shows a placeholder. |
| 503 | Google failed or today's lookup limit is used up. The next request tries again. |

The app can build the address itself from the venue id, so plans do not carry a photo field and old saved plans get
photos too.

## How a photo is found (two requests at Google)

1. Search for `name, address` near the venue (`places:searchText`, radius 300 m, one result). The field mask asks only for
   `places.id`, `places.location` and `places.photos`, because Google bills by the fields requested.
2. If the place found is more than 250 m from the venue's coordinates, it is ignored. This stops a wrong place with a
   similar name from showing its picture.
3. Ask for the first photo of the place with `skipHttpRedirect=true` and a width of at most 800 px. Google answers with
   JSON that holds `photoUri`, the link to the picture.
4. Answer the app with a redirect to that link.

Only the memory of the running server is used: how many lookups were made today, and which venues Google had no photo
for (not looked up again for 24 hours). A restart forgets both.

## Cost

Every request that reaches Google is two billed requests, so the number of lookups matters. Three things keep it low:
the app and any cache may keep the redirect for an hour (`Places:RedirectCacheMinutes`), a venue with no photo is not
asked again for 24 hours, and a daily limit stops everything for the day once it is used up.

Google's prices are per 1,000 requests with a free amount each month (about 5,000 for the search and 1,000 for the
photo link). Check the current list before raising the limit: https://developers.google.com/maps/billing-and-pricing/pricing

## Settings

| Setting | Default | Meaning |
| --- | --- | --- |
| `Places:ApiKey` | none | Google key allowed to use Places API (New). Without it every venue answers 404. |
| `Places:MaxLookupsPerDay` | 200 | Most venues looked up at Google per UTC day for everyone together. When it is used up the endpoint answers 503. |
| `Places:RedirectCacheMinutes` | 60 | How long the app and any cache may keep the redirect. |
| `Places:RetryNoPhotoAfterHours` | 24 | When to look again for a venue Google had no photo for. |
| `Places:MaxDistanceMeters` | 250 | How far the found place may be from the venue. |
| `Places:MaxWidthPx` | 800 | Size of the picture asked for. |
| `Places:TimeoutSeconds` | 10 | Timeout for each Google request. |

### Local development

The key never goes into the repository or `app/.env`. Put it in user secrets, from `backend/src/LinkUp.Api`:

```powershell
dotnet user-secrets set "Places:ApiKey" "<your key>"
```

In Google Cloud, enable **Places API (New)** for the project and allow it in the key's API restrictions.

### Production

Set `Places__ApiKey` in the Dokploy environment of the API.

## Credits

Google asks that photos show their author. The author name is sent in `X-Photo-Credit` so the app can show it.
