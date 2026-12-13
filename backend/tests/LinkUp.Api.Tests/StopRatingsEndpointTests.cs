using System.Net;
using System.Net.Http.Headers;
using System.Net.Http.Json;
using System.Text.Json;
using Microsoft.EntityFrameworkCore;

namespace LinkUp.Api.Tests;

// Needs PostgreSQL: run `docker compose up -d` first
public sealed class StopRatingsEndpointTests(AuthApiFactory factory) : IClassFixture<AuthApiFactory>
{
    private const string Password = "correct-horse-battery";
    private static readonly DateTimeOffset Evening = new(2026, 11, 6, 20, 0, 0, TimeSpan.FromHours(1));

    private sealed record Account(HttpClient Client, string Email);

    private async Task<Account> NewAccountAsync()
    {
        var email = $"{Guid.NewGuid():N}@example.com";
        using var anonymous = factory.CreateClient();
        var response = await anonymous.PostAsJsonAsync("/api/auth/register", new { email, password = Password, displayName = "Ann" });
        response.EnsureSuccessStatusCode();
        return new Account(ClientWithToken(await TokenFromAsync(response)), email);
    }

    /// <summary>The same account signing in again, as on another device.</summary>
    private async Task<HttpClient> LoginAsync(string email)
    {
        using var anonymous = factory.CreateClient();
        var response = await anonymous.PostAsJsonAsync("/api/auth/login", new { email, password = Password });
        response.EnsureSuccessStatusCode();
        return ClientWithToken(await TokenFromAsync(response));
    }

    private static async Task<string> TokenFromAsync(HttpResponseMessage response)
    {
        using var body = JsonDocument.Parse(await response.Content.ReadAsStringAsync());
        return body.RootElement.GetProperty("accessToken").GetString()!;
    }

    private HttpClient ClientWithToken(string token)
    {
        var client = factory.CreateClient();
        client.DefaultRequestHeaders.Authorization = new AuthenticationHeaderValue("Bearer", token);
        return client;
    }

    private async Task<int[]> VenueIdsAsync(int count) =>
        await factory.WithDbAsync(db => db.Venues.OrderBy(v => v.Id).Select(v => v.Id).Take(count).ToArrayAsync());

    private static object Stop(int venueId, int position) => new
    {
        venue = new { id = venueId.ToString(), name = "ignored", category = "dinner", address = "ignored", latitude = 0, longitude = 0, priceLevel = (int?)null },
        startTime = Evening.AddHours(position * 2),
        endTime = Evening.AddHours(position * 2 + 1),
        estimatedCostPerPerson = (decimal?)12.5m,
        distanceKm = position == 0 ? 0 : 0.8,
    };

    private static object Plan(Guid id, params object[] items) => new
    {
        id = id.ToString(),
        title = "Tapas and drinks",
        summary = "Dinner, then a bar nearby.",
        items,
        estimatedCostPerPerson = (decimal?)25m,
        estimatedTotalCost = (decimal?)50m,
        totalDistanceKm = 0.8,
    };

    // A signed-in account that saved a plan with one stop per venue
    private async Task<(Account Account, Guid PlanId, int[] Venues)> SavedPlanAsync(int stops = 3)
    {
        var venues = await VenueIdsAsync(stops);
        var account = await NewAccountAsync();
        var planId = Guid.NewGuid();
        using var saved = await account.Client.PutAsJsonAsync($"/api/saved-plans/{planId}",
            Plan(planId, [.. venues.Select((venue, position) => Stop(venue, position))]));
        saved.EnsureSuccessStatusCode();
        return (account, planId, venues);
    }

    private static Task<HttpResponseMessage> RateAsync(HttpClient client, Guid planId, params (int Position, bool Liked)[] ratings) =>
        client.PutAsJsonAsync($"/api/saved-plans/{planId}/ratings",
            new { ratings = ratings.Select(r => new { position = r.Position, liked = r.Liked }) });

    private static async Task<JsonElement> RatingsOfAsync(HttpResponseMessage response)
    {
        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        return JsonDocument.Parse(await response.Content.ReadAsStringAsync()).RootElement.GetProperty("ratings");
    }

    private static async Task<JsonElement> ListAsync(HttpClient client, Guid planId)
    {
        using var response = await client.GetAsync($"/api/saved-plans/{planId}/ratings");
        return await RatingsOfAsync(response);
    }

    private Task<int> RatingRowsAsync(Guid planId) =>
        factory.WithDbAsync(db => db.StopRatings.CountAsync(r => r.SourcePlanId == planId));

    [Fact]
    public async Task Every_endpoint_needs_a_signed_in_account()
    {
        using var anonymous = factory.CreateClient();
        var id = Guid.NewGuid();

        Assert.Equal(HttpStatusCode.Unauthorized, (await anonymous.GetAsync($"/api/saved-plans/{id}/ratings")).StatusCode);
        Assert.Equal(HttpStatusCode.Unauthorized, (await anonymous.PutAsJsonAsync($"/api/saved-plans/{id}/ratings", new { })).StatusCode);
        Assert.Equal(HttpStatusCode.Unauthorized, (await anonymous.DeleteAsync($"/api/saved-plans/{id}/ratings/0")).StatusCode);
    }

    [Fact]
    public async Task A_saved_plan_starts_without_ratings()
    {
        var (account, planId, _) = await SavedPlanAsync();

        Assert.Equal(0, (await ListAsync(account.Client, planId)).GetArrayLength());
    }

    [Fact]
    public async Task Rated_stops_are_listed_in_stop_order_with_the_venue_of_the_saved_plan()
    {
        var (account, planId, venues) = await SavedPlanAsync();

        // Rated out of order, and the stop in the middle is skipped.
        using var response = await RateAsync(account.Client, planId, (2, false), (0, true));
        var rated = await RatingsOfAsync(response);

        Assert.Equal(2, rated.GetArrayLength());
        Assert.Equal(0, rated[0].GetProperty("position").GetInt32());
        Assert.Equal(venues[0], rated[0].GetProperty("venueId").GetInt32());
        Assert.True(rated[0].GetProperty("liked").GetBoolean());
        Assert.Equal(2, rated[1].GetProperty("position").GetInt32());
        Assert.Equal(venues[2], rated[1].GetProperty("venueId").GetInt32());
        Assert.False(rated[1].GetProperty("liked").GetBoolean());
    }

    [Fact]
    public async Task The_ratings_are_there_when_the_account_signs_in_again()
    {
        var (account, planId, _) = await SavedPlanAsync();
        (await RateAsync(account.Client, planId, (1, true))).EnsureSuccessStatusCode();

        var otherDevice = await LoginAsync(account.Email);

        var rated = await ListAsync(otherDevice, planId);
        Assert.Equal(1, Assert.Single(rated.EnumerateArray()).GetProperty("position").GetInt32());
    }

    [Fact]
    public async Task Stops_that_are_not_listed_keep_their_rating()
    {
        var (account, planId, _) = await SavedPlanAsync();
        (await RateAsync(account.Client, planId, (0, true))).EnsureSuccessStatusCode();

        using var response = await RateAsync(account.Client, planId, (1, false));

        var rated = await RatingsOfAsync(response);
        Assert.Equal([0, 1], rated.EnumerateArray().Select(r => r.GetProperty("position").GetInt32()));
    }

    [Fact]
    public async Task Rating_a_stop_again_changes_the_rating()
    {
        var (account, planId, _) = await SavedPlanAsync();
        (await RateAsync(account.Client, planId, (0, true))).EnsureSuccessStatusCode();
        var first = Assert.Single((await ListAsync(account.Client, planId)).EnumerateArray());

        await Task.Delay(20); // so the change has a later time
        using var response = await RateAsync(account.Client, planId, (0, false));

        var changed = Assert.Single((await RatingsOfAsync(response)).EnumerateArray());
        Assert.False(changed.GetProperty("liked").GetBoolean());
        Assert.True(changed.GetProperty("updatedAt").GetDateTimeOffset() > first.GetProperty("updatedAt").GetDateTimeOffset());
        Assert.Equal(1, await RatingRowsAsync(planId));
    }

    [Fact]
    public async Task Sending_the_same_rating_again_changes_nothing()
    {
        var (account, planId, _) = await SavedPlanAsync();
        (await RateAsync(account.Client, planId, (0, true))).EnsureSuccessStatusCode();
        var first = Assert.Single((await ListAsync(account.Client, planId)).EnumerateArray());

        await Task.Delay(20);
        using var response = await RateAsync(account.Client, planId, (0, true));

        var again = Assert.Single((await RatingsOfAsync(response)).EnumerateArray());
        Assert.Equal(first.GetProperty("updatedAt").GetDateTimeOffset(), again.GetProperty("updatedAt").GetDateTimeOffset());
    }

    [Fact]
    public async Task A_rating_can_be_removed_and_removing_it_twice_is_harmless()
    {
        var (account, planId, _) = await SavedPlanAsync();
        (await RateAsync(account.Client, planId, (0, true), (1, true))).EnsureSuccessStatusCode();

        Assert.Equal(HttpStatusCode.NoContent, (await account.Client.DeleteAsync($"/api/saved-plans/{planId}/ratings/0")).StatusCode);
        Assert.Equal(HttpStatusCode.NoContent, (await account.Client.DeleteAsync($"/api/saved-plans/{planId}/ratings/0")).StatusCode);
        Assert.Equal(HttpStatusCode.NoContent, (await account.Client.DeleteAsync($"/api/saved-plans/{planId}/ratings/2")).StatusCode);

        var left = Assert.Single((await ListAsync(account.Client, planId)).EnumerateArray());
        Assert.Equal(1, left.GetProperty("position").GetInt32());
    }

    [Fact]
    public async Task A_plan_that_is_not_saved_cannot_be_rated_or_listed()
    {
        var account = await NewAccountAsync();
        var unknown = Guid.NewGuid();

        Assert.Equal(HttpStatusCode.NotFound, (await account.Client.GetAsync($"/api/saved-plans/{unknown}/ratings")).StatusCode);
        Assert.Equal(HttpStatusCode.NotFound, (await RateAsync(account.Client, unknown, (0, true))).StatusCode);
        Assert.Equal(0, await RatingRowsAsync(unknown));
    }

    [Fact]
    public async Task Another_account_cannot_rate_or_see_the_plan()
    {
        var (owner, planId, _) = await SavedPlanAsync();
        (await RateAsync(owner.Client, planId, (0, true))).EnsureSuccessStatusCode();
        var stranger = await NewAccountAsync();

        Assert.Equal(HttpStatusCode.NotFound, (await stranger.Client.GetAsync($"/api/saved-plans/{planId}/ratings")).StatusCode);
        Assert.Equal(HttpStatusCode.NotFound, (await RateAsync(stranger.Client, planId, (1, false))).StatusCode);
        // Their clear changes nothing of the owner's.
        Assert.Equal(HttpStatusCode.NoContent, (await stranger.Client.DeleteAsync($"/api/saved-plans/{planId}/ratings/0")).StatusCode);
        Assert.Equal(0, Assert.Single((await ListAsync(owner.Client, planId)).EnumerateArray()).GetProperty("position").GetInt32());
    }

    [Fact]
    public async Task Two_accounts_that_saved_the_same_plan_rate_it_separately()
    {
        var venues = await VenueIdsAsync(2);
        var planId = Guid.NewGuid();
        var plan = Plan(planId, Stop(venues[0], 0), Stop(venues[1], 1));
        var ann = await NewAccountAsync();
        var ben = await NewAccountAsync();
        (await ann.Client.PutAsJsonAsync($"/api/saved-plans/{planId}", plan)).EnsureSuccessStatusCode();
        (await ben.Client.PutAsJsonAsync($"/api/saved-plans/{planId}", plan)).EnsureSuccessStatusCode();

        (await RateAsync(ann.Client, planId, (0, true))).EnsureSuccessStatusCode();
        (await RateAsync(ben.Client, planId, (0, false))).EnsureSuccessStatusCode();

        Assert.True(Assert.Single((await ListAsync(ann.Client, planId)).EnumerateArray()).GetProperty("liked").GetBoolean());
        Assert.False(Assert.Single((await ListAsync(ben.Client, planId)).EnumerateArray()).GetProperty("liked").GetBoolean());
    }

    [Fact]
    public async Task Ratings_that_are_not_acceptable_are_rejected_and_nothing_is_saved()
    {
        var (account, planId, _) = await SavedPlanAsync(stops: 2);

        // A stop the plan doesn't have, one valid rating next to it, so nothing may be saved
        Assert.Equal(HttpStatusCode.BadRequest, (await RateAsync(account.Client, planId, (0, true), (5, true))).StatusCode);
        // The same stop twice
        Assert.Equal(HttpStatusCode.BadRequest, (await RateAsync(account.Client, planId, (0, true), (0, false))).StatusCode);
        // A negative stop
        Assert.Equal(HttpStatusCode.BadRequest, (await RateAsync(account.Client, planId, (-1, true))).StatusCode);
        // Nothing to rate
        Assert.Equal(HttpStatusCode.BadRequest, (await RateAsync(account.Client, planId)).StatusCode);
        // Too many
        var tooMany = Enumerable.Range(0, 11).Select(i => (i, true)).ToArray();
        Assert.Equal(HttpStatusCode.BadRequest, (await RateAsync(account.Client, planId, tooMany)).StatusCode);

        Assert.Equal(0, await RatingRowsAsync(planId));
    }

    [Fact]
    public async Task A_rating_without_liked_or_position_is_rejected()
    {
        var (account, planId, _) = await SavedPlanAsync();

        var noLiked = await account.Client.PutAsJsonAsync($"/api/saved-plans/{planId}/ratings", new { ratings = new[] { new { position = 0 } } });
        var noPosition = await account.Client.PutAsJsonAsync($"/api/saved-plans/{planId}/ratings", new { ratings = new[] { new { liked = true } } });
        var noRatings = await account.Client.PutAsJsonAsync($"/api/saved-plans/{planId}/ratings", new { });

        Assert.Equal(HttpStatusCode.BadRequest, noLiked.StatusCode);
        Assert.Equal(HttpStatusCode.BadRequest, noPosition.StatusCode);
        Assert.Equal(HttpStatusCode.BadRequest, noRatings.StatusCode);
        Assert.Equal(0, await RatingRowsAsync(planId));
    }

    [Fact]
    public async Task Saving_the_plan_again_keeps_the_ratings()
    {
        var (account, planId, venues) = await SavedPlanAsync(stops: 2);
        (await RateAsync(account.Client, planId, (0, true))).EnsureSuccessStatusCode();

        // Saving replaces the plan's row, which must not take the ratings with it.
        using var saved = await account.Client.PutAsJsonAsync($"/api/saved-plans/{planId}",
            Plan(planId, Stop(venues[0], 0), Stop(venues[1], 1)));
        saved.EnsureSuccessStatusCode();

        Assert.Equal(1, (await ListAsync(account.Client, planId)).GetArrayLength());
    }

    [Fact]
    public async Task Deleting_the_saved_plan_keeps_what_the_account_said_about_the_places()
    {
        var (account, planId, venues) = await SavedPlanAsync(stops: 2);
        (await RateAsync(account.Client, planId, (0, true), (1, false))).EnsureSuccessStatusCode();

        (await account.Client.DeleteAsync($"/api/saved-plans/{planId}")).EnsureSuccessStatusCode();

        // The plan can no longer be rated or listed, but the opinions about its venues stay.
        Assert.Equal(HttpStatusCode.NotFound, (await account.Client.GetAsync($"/api/saved-plans/{planId}/ratings")).StatusCode);
        var kept = await factory.WithDbAsync(db =>
            db.StopRatings.Where(r => r.SourcePlanId == planId).OrderBy(r => r.Position).Select(r => new { r.VenueId, r.Liked }).ToListAsync());
        Assert.Equal([venues[0], venues[1]], kept.Select(r => r.VenueId));
        Assert.Equal([true, false], kept.Select(r => r.Liked));
    }

    [Fact]
    public async Task The_venue_comes_from_the_saved_plan_and_not_from_the_request()
    {
        var (account, planId, venues) = await SavedPlanAsync(stops: 1);

        // A request can't name a venue at all: an extra field is ignored.
        using var response = await account.Client.PutAsJsonAsync($"/api/saved-plans/{planId}/ratings",
            new { ratings = new[] { new { position = 0, liked = true, venueId = 999999 } } });

        var rated = Assert.Single((await RatingsOfAsync(response)).EnumerateArray());
        Assert.Equal(venues[0], rated.GetProperty("venueId").GetInt32());
    }
}
