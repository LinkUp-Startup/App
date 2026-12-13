using System.Net;
using System.Net.Http.Headers;
using System.Net.Http.Json;
using System.Text.Json;
using LinkUp.Api.Services;
using Microsoft.EntityFrameworkCore;

namespace LinkUp.Api.Tests;

/// <summary>
/// Longer history (#307, #310): a premium account keeps more than 20 plans, past nights included, and a free account
/// keeps up to 20. Everything goes through the real endpoints. Needs PostgreSQL: run `docker compose up -d` first.
/// </summary>
public sealed class LongerHistoryEndpointTests(AuthApiFactory factory) : IClassFixture<AuthApiFactory>
{
    private const int Limit = SavedPlanService.FreePlanLimit;

    private sealed record Account(HttpClient Client, Guid Id);

    private async Task<Account> NewAccountAsync(bool premium = false)
    {
        using var anonymous = factory.CreateClient();
        var response = await anonymous.PostAsJsonAsync("/api/auth/register", new
        {
            email = $"{Guid.NewGuid():N}@example.com", password = "correct-horse-battery", displayName = "Ann",
        });
        response.EnsureSuccessStatusCode();
        using var body = JsonDocument.Parse(await response.Content.ReadAsStringAsync());
        var client = factory.CreateClient();
        client.DefaultRequestHeaders.Authorization =
            new AuthenticationHeaderValue("Bearer", body.RootElement.GetProperty("accessToken").GetString());
        var account = new Account(client, body.RootElement.GetProperty("user").GetProperty("id").GetGuid());
        if (premium) await SetPremiumUntilAsync(account, DateTimeOffset.UtcNow.AddDays(30));
        return account;
    }

    private Task SetPremiumUntilAsync(Account account, DateTimeOffset until) => factory.WithDbAsync(async db =>
    {
        (await db.Users.SingleAsync(u => u.Id == account.Id)).PremiumUntil = until;
        return await db.SaveChangesAsync();
    });

    private Task<int> VenueIdAsync() => factory.WithDbAsync(db => db.Venues.OrderBy(v => v.Id).Select(v => v.Id).FirstAsync());

    /// <summary>A one-stop night on the given evening, as the app saves it.</summary>
    private static object Night(Guid id, int venueId, DateTimeOffset evening) => new
    {
        id = id.ToString(),
        title = $"Night of {evening:dd MMM yyyy}",
        summary = "Dinner.",
        items = new[]
        {
            new
            {
                venue = new { id = venueId.ToString(), name = "x", category = "dinner", address = "x", latitude = 0, longitude = 0, priceLevel = (int?)null },
                startTime = evening,
                endTime = evening.AddHours(2),
                estimatedCostPerPerson = (decimal?)15m,
                distanceKm = 0.0,
            },
        },
        estimatedCostPerPerson = (decimal?)15m,
        estimatedTotalCost = (decimal?)30m,
        totalDistanceKm = 0.0,
    };

    private static Task<HttpResponseMessage> SaveAsync(Account account, Guid id, object plan) =>
        account.Client.PutAsJsonAsync($"/api/saved-plans/{id}", plan);

    /// <summary>Saves <paramref name="count"/> nights a week apart, starting from <paramref name="first"/>.</summary>
    private static async Task<Dictionary<Guid, DateTimeOffset>> SaveNightsAsync(
        Account account, int venueId, int count, DateTimeOffset first)
    {
        var nights = new Dictionary<Guid, DateTimeOffset>();
        for (var i = 0; i < count; i++)
        {
            var id = Guid.NewGuid();
            var evening = first.AddDays(7 * i);
            using var response = await SaveAsync(account, id, Night(id, venueId, evening));
            Assert.True(response.StatusCode == HttpStatusCode.OK, $"Save {i + 1} of {count}: {response.StatusCode}");
            nights[id] = evening;
        }
        return nights;
    }

    private static async Task<JsonElement[]> ListAsync(Account account)
    {
        using var response = await account.Client.GetAsync("/api/saved-plans");
        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        using var body = JsonDocument.Parse(await response.Content.ReadAsStringAsync());
        return body.RootElement.GetProperty("plans").EnumerateArray().Select(p => p.Clone()).ToArray();
    }

    private static readonly DateTimeOffset LastYear = new(2025, 12, 5, 20, 0, 0, TimeSpan.FromHours(1));
    private static readonly DateTimeOffset NextYear = new(2027, 1, 8, 20, 0, 0, TimeSpan.FromHours(1));

    [Fact]
    public async Task A_premium_account_saves_more_than_20_plans_and_lists_its_past_nights()
    {
        var venueId = await VenueIdAsync();
        var premium = await NewAccountAsync(premium: true);

        // 18 nights that are over and 8 still to come: 26 in all, through the real endpoint.
        var saved = await SaveNightsAsync(premium, venueId, 18, LastYear);
        foreach (var (id, evening) in await SaveNightsAsync(premium, venueId, 8, NextYear)) saved[id] = evening;

        var listed = await ListAsync(premium);

        Assert.Equal(26, listed.Length);
        // Every night comes back whole: same plan, same evening, past ones included.
        foreach (var entry in listed)
        {
            var plan = entry.GetProperty("plan");
            var id = Guid.Parse(plan.GetProperty("id").GetString()!);
            var start = plan.GetProperty("items")[0].GetProperty("startTime").GetDateTimeOffset();
            Assert.Equal(saved[id], start);
        }
        Assert.Equal(18, listed.Count(p => p.GetProperty("plan").GetProperty("items")[0]
            .GetProperty("endTime").GetDateTimeOffset() < DateTimeOffset.UtcNow));
    }

    [Fact]
    public async Task A_free_account_keeps_its_past_nights_but_no_more_than_20_plans()
    {
        var venueId = await VenueIdAsync();
        var free = await NewAccountAsync();
        await SaveNightsAsync(free, venueId, Limit, LastYear);

        var extra = Guid.NewGuid();
        using var refused = await SaveAsync(free, extra, Night(extra, venueId, NextYear));

        Assert.Equal(HttpStatusCode.Conflict, refused.StatusCode);
        var listed = await ListAsync(free);
        Assert.Equal(Limit, listed.Length);
        Assert.All(listed, p => Assert.True(
            p.GetProperty("plan").GetProperty("items")[0].GetProperty("endTime").GetDateTimeOffset() < DateTimeOffset.UtcNow));
    }

    [Fact]
    public async Task Two_saves_at_once_on_the_last_free_place_let_exactly_one_in()
    {
        var venueId = await VenueIdAsync();
        var free = await NewAccountAsync();
        await SaveNightsAsync(free, venueId, Limit - 1, LastYear);

        // A double tap on two plans, or two devices: the account lock makes them take turns.
        var (a, b) = (Guid.NewGuid(), Guid.NewGuid());
        var responses = await Task.WhenAll(
            SaveAsync(free, a, Night(a, venueId, NextYear)),
            SaveAsync(free, b, Night(b, venueId, NextYear.AddDays(1))));

        Assert.Equal(
            [HttpStatusCode.OK, HttpStatusCode.Conflict], // 200 sorts before 409
            responses.Select(r => r.StatusCode).OrderBy(s => s));
        Assert.Equal(Limit, (await ListAsync(free)).Length);
        foreach (var response in responses) response.Dispose();
    }

    [Fact]
    public async Task After_premium_runs_out_a_new_plan_fits_only_below_20()
    {
        var venueId = await VenueIdAsync();
        var account = await NewAccountAsync(premium: true);
        var saved = (await SaveNightsAsync(account, venueId, 25, LastYear)).Keys.ToList();
        await SetPremiumUntilAsync(account, DateTimeOffset.UtcNow.AddMinutes(-1));

        // Down to exactly 20: still full.
        foreach (var id in saved.Take(5))
            (await account.Client.DeleteAsync($"/api/saved-plans/{id}")).EnsureSuccessStatusCode();
        var next = Guid.NewGuid();
        using (var refused = await SaveAsync(account, next, Night(next, venueId, NextYear)))
            Assert.Equal(HttpStatusCode.Conflict, refused.StatusCode);

        // One more deleted: room for one.
        (await account.Client.DeleteAsync($"/api/saved-plans/{saved[5]}")).EnsureSuccessStatusCode();
        using var accepted = await SaveAsync(account, next, Night(next, venueId, NextYear));
        Assert.Equal(HttpStatusCode.OK, accepted.StatusCode);
        Assert.Equal(Limit, (await ListAsync(account)).Length);
    }

    [Fact]
    public async Task The_limit_is_per_account()
    {
        var venueId = await VenueIdAsync();
        var (full, other) = (await NewAccountAsync(), await NewAccountAsync());
        await SaveNightsAsync(full, venueId, Limit, LastYear);

        var id = Guid.NewGuid();
        using var saved = await SaveAsync(other, id, Night(id, venueId, NextYear));

        Assert.Equal(HttpStatusCode.OK, saved.StatusCode);
    }
}
