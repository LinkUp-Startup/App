using System.Net.Http.Headers;
using System.Net.Http.Json;
using System.Text.Json;
using LinkUp.Api.Data.Entities;
using LinkUp.Api.Dtos;
using LinkUp.Api.Planning;
using LinkUp.Api.Services;
using Microsoft.AspNetCore.Mvc.Testing;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.DependencyInjection.Extensions;

namespace LinkUp.Api.Tests;

// Needs PostgreSQL: run `docker compose up -d` first
/// <summary>A logged-in person's ratings reach the planner through /api/plans/generate (#340).</summary>
public sealed class TasteEndpointTests(AuthApiFactory factory) : IClassFixture<AuthApiFactory>
{
    private const string Password = "correct-horse-battery";
    private static readonly DateTimeOffset Evening = new(2026, 11, 6, 20, 0, 0, TimeSpan.FromHours(1));

    private static readonly object GenerateRequest = new
    {
        preferences = new
        {
            budgetPerPerson = 30,
            groupSize = 2,
            activities = new[] { "drinks" },
            startTime = "2026-10-30T20:00:00Z",
            endTime = "2026-10-31T02:00:00Z",
            maxDistanceKm = 3,
            transport = new[] { "walking" },
        },
    };

    // Returns a fixed list of priced venues, whatever the request, and remembers what the planner was given.
    private sealed class FixedFilter(IReadOnlyList<Venue> venues) : IVenueFilteringService
    {
        public Task<IReadOnlyList<Venue>> FilterAsync(NightPreferencesDto preferences, CancellationToken cancellationToken) =>
            Task.FromResult(venues);

        public Task<IReadOnlyList<Venue>> FilterAsync(
            NightPreferencesDto preferences, double startLatitude, double startLongitude, CancellationToken cancellationToken) =>
            Task.FromResult(venues);
    }

    private sealed class RecordingPlanService : IPlanService
    {
        public List<int>? CandidateIds { get; private set; }

        public TasteProfile? Taste { get; private set; }

        public Task<IReadOnlyList<PlanDto>> GeneratePlansAsync(
            NightPreferencesDto preferences, IReadOnlyList<Venue> candidates, CancellationToken cancellationToken) =>
            GeneratePlansAsync(preferences, candidates, null, null, cancellationToken);

        public Task<IReadOnlyList<PlanDto>> GeneratePlansAsync(
            NightPreferencesDto preferences, IReadOnlyList<Venue> candidates, TasteProfile? taste,
            OutdoorAvailability? outdoor, CancellationToken cancellationToken)
        {
            CandidateIds = [.. candidates.Select(v => v.Id)];
            Taste = taste;
            return new StubPlanService(new PlanCostService()).GeneratePlansAsync(preferences, candidates, cancellationToken);
        }
    }

    private async Task<HttpClient> NewAccountAsync()
    {
        using var anonymous = factory.CreateClient();
        var response = await anonymous.PostAsJsonAsync("/api/auth/register",
            new { email = $"{Guid.NewGuid():N}@example.com", password = Password, displayName = "Ann" });
        response.EnsureSuccessStatusCode();
        using var body = JsonDocument.Parse(await response.Content.ReadAsStringAsync());
        return ClientWithToken(body.RootElement.GetProperty("accessToken").GetString()!);
    }

    private HttpClient ClientWithToken(string token, WebApplicationFactory<Program>? from = null)
    {
        var client = (from ?? factory).CreateClient();
        client.DefaultRequestHeaders.Authorization = new AuthenticationHeaderValue("Bearer", token);
        return client;
    }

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
        title = "A night",
        summary = "Two bars.",
        items,
        estimatedCostPerPerson = (decimal?)25m,
        estimatedTotalCost = (decimal?)50m,
        totalDistanceKm = 0.8,
    };

    private static Venue Priced(int id) => new()
    {
        Id = id, Name = $"Venue {id}", Address = "a", Category = VenueCategory.Bar, Latitude = 41.6176, Longitude = 0.62,
        EntranceFee = 0, MinSpend = 5, MaxSpend = 5,
    };

    private Task<int[]> VenueIdsAsync(int count) =>
        factory.WithDbAsync(db => db.Venues.OrderBy(v => v.Id).Select(v => v.Id).Take(count).ToArrayAsync());

    private (WebApplicationFactory<Program> Factory, RecordingPlanService Plans) Planning(IReadOnlyList<Venue> venues)
    {
        var plans = new RecordingPlanService();
        var planning = factory.WithWebHostBuilder(builder => builder.ConfigureServices(services =>
        {
            services.RemoveAll<IPlanService>();
            services.AddSingleton<IPlanService>(plans);
            services.RemoveAll<IVenueFilteringService>();
            services.AddSingleton<IVenueFilteringService>(new FixedFilter(venues));
        }));
        return (planning, plans);
    }

    [Fact]
    public async Task A_logged_in_person_gets_plans_without_the_venues_they_disliked()
    {
        var venueIds = await VenueIdsAsync(3);
        var client = await NewAccountAsync();
        var planId = Guid.NewGuid();
        (await client.PutAsJsonAsync($"/api/saved-plans/{planId}",
            Plan(planId, [.. venueIds.Select((venue, position) => Stop(venue, position))]))).EnsureSuccessStatusCode();
        (await client.PutAsJsonAsync($"/api/saved-plans/{planId}/ratings",
            new { ratings = new[] { new { position = 0, liked = false }, new { position = 1, liked = true } } }))
            .EnsureSuccessStatusCode();
        var token = client.DefaultRequestHeaders.Authorization!.Parameter!;
        var (planning, plans) = Planning([.. venueIds.Select(Priced), Priced(900), Priced(901)]);
        using var _ = planning;

        using var response = await ClientWithToken(token, planning).PostAsJsonAsync("/api/plans/generate", GenerateRequest);

        response.EnsureSuccessStatusCode();
        Assert.DoesNotContain(venueIds[0], plans.CandidateIds!);
        Assert.Contains(venueIds[1], plans.CandidateIds!);
        Assert.Equal([venueIds[1]], plans.Taste!.LikedVenueIds);
        Assert.Equal([venueIds[0]], plans.Taste.DislikedVenueIds);
    }

    [Fact]
    public async Task A_guest_gets_every_venue_and_no_taste()
    {
        var (planning, plans) = Planning([Priced(900), Priced(901), Priced(902)]);
        using var _ = planning;

        using var response = await planning.CreateClient().PostAsJsonAsync("/api/plans/generate", GenerateRequest);

        response.EnsureSuccessStatusCode();
        Assert.Equal([900, 901, 902], plans.CandidateIds);
        Assert.Null(plans.Taste);
    }

    [Fact]
    public async Task A_person_who_has_not_rated_anything_gets_an_empty_taste()
    {
        var client = await NewAccountAsync();
        var token = client.DefaultRequestHeaders.Authorization!.Parameter!;
        var (planning, plans) = Planning([Priced(900), Priced(901)]);
        using var _ = planning;

        using var response = await ClientWithToken(token, planning).PostAsJsonAsync("/api/plans/generate", GenerateRequest);

        response.EnsureSuccessStatusCode();
        Assert.Equal([900, 901], plans.CandidateIds);
        Assert.True(plans.Taste!.IsEmpty);
    }
}
