using System.Net;
using System.Net.Http.Json;
using System.Text.Json;
using LinkUp.Api.Ai;
using LinkUp.Api.Data.Entities;
using LinkUp.Api.Dtos;
using LinkUp.Api.Planning;
using LinkUp.Api.Services;
using Microsoft.AspNetCore.Hosting;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.DependencyInjection.Extensions;
using static LinkUp.Api.Tests.PlanTestData;

namespace LinkUp.Api.Tests;

// Every case gets a migrated PostgreSQL database. The test origin is far from the seeded venues.
public sealed class SponsoredPlanEndpointTests : IDisposable
{
    private readonly AuthApiFactory _factory = new();

    public void Dispose() => _factory.Dispose();

    private static Venue Bar(int id, decimal fee, bool promoted = false)
    {
        var venue = Venue(id, latitude: 50);
        venue.EntranceFee = fee;
        venue.IsPromoted = promoted;
        return venue;
    }

    private Task InsertAsync(params Venue[] venues) => _factory.WithDbAsync(db =>
    {
        db.Venues.AddRange(venues);
        return db.SaveChangesAsync();
    });

    private static Task<HttpResponseMessage> GenerateAsync(HttpClient client, int size = 2,
        string[]? transport = null) => client.PostAsJsonAsync("/api/plans/generate", new
    {
        preferences = new
        {
            budgetPerPerson = 50, groupSize = size, activities = new[] { "drinks" },
            startTime = Start, endTime = End, maxDistanceKm = 1,
            startLocation = new { latitude = 50, longitude = 0.62 },
            transport = transport ?? ["walking"],
        },
    });

    private static async Task<JsonElement[]> ReadPlansAsync(HttpResponseMessage response, params string[] promotedIds)
    {
        response.EnsureSuccessStatusCode();
        var body = await response.Content.ReadFromJsonAsync<JsonElement>();
        var plans = body.GetProperty("plans").EnumerateArray().ToArray();
        Assert.InRange(plans.Length, 2, 3);
        foreach (var plan in plans)
        {
            var items = plan.GetProperty("items").EnumerateArray().ToArray();
            Assert.NotEmpty(items);
            // Count by database identity as well as checking the wire flag. A missing label can't mask a violation.
            var venues = items.Select(item => item.GetProperty("venue")).ToArray();
            Assert.InRange(venues.Count(v => promotedIds.Contains(v.GetProperty("id").GetString())), 0, 1);
            foreach (var venue in venues)
            {
                Assert.Equal(promotedIds.Contains(venue.GetProperty("id").GetString()),
                    venue.GetProperty("isPromoted").GetBoolean());
            }
            var total = plan.GetProperty("estimatedTotalCost").GetDecimal();
            Assert.InRange(total, 0m, 100m);
            Assert.Equal(2 * items.Sum(item => item.GetProperty("estimatedCostPerPerson").GetDecimal()), total);
            Assert.All(items, item =>
            {
                var start = item.GetProperty("startTime").GetDateTimeOffset();
                var end = item.GetProperty("endTime").GetDateTimeOffset();
                Assert.InRange(start, Start, End);
                Assert.InRange(end, start + PlanValidator.MinStopDuration, End);
            });
        }
        return plans;
    }

    private static string[] Ids(JsonElement plan) => plan.GetProperty("items").EnumerateArray()
        .Select(item => item.GetProperty("venue").GetProperty("id").GetString()!).ToArray();

    [Fact]
    public async Task Database_promotion_changes_priority_and_disclosure_but_the_public_cannot_change_it()
    {
        await InsertAsync(Bar(9301, 50), Bar(9302, 50), Bar(9303, 50));
        using var host = _factory.WithWebHostBuilder(builder => builder.UseSetting("Ai:ApiKey", ""));
        using var client = host.CreateClient();
        using var before = await GenerateAsync(client);
        Assert.Equal(["9301", "9302"], (await ReadPlansAsync(before)).SelectMany(Ids));

        using var attempt = await client.PutAsJsonAsync("/api/venues/9303", new { isPromoted = true });
        Assert.Equal(HttpStatusCode.MethodNotAllowed, attempt.StatusCode);
        await _factory.WithDbAsync(async db =>
        {
            var venue = await db.Venues.SingleAsync(v => v.Id == 9303);
            Assert.False(venue.IsPromoted);
            venue.IsPromoted = true;
            return await db.SaveChangesAsync();
        });

        using var after = await GenerateAsync(client);
        var plans = await ReadPlansAsync(after, "9303");
        Assert.Equal(["9303", "9301"], plans.SelectMany(Ids));
        Assert.Equal(100m, plans[0].GetProperty("estimatedTotalCost").GetDecimal());
        var venueJson = plans[0].GetProperty("items")[0].GetProperty("venue");
        Assert.Equal(["address", "category", "id", "isPromoted", "latitude", "longitude", "name", "priceLevel"],
            venueJson.EnumerateObject().Select(p => p.Name).Order(StringComparer.Ordinal));
    }

    private sealed class ScriptedAi(params AiPlan[] plans) : IAiClient
    {
        public List<AiJsonRequest> Requests { get; } = [];

        public Task<AiJsonResponse> CompleteJsonAsync(AiJsonRequest request, CancellationToken cancellationToken)
        {
            Requests.Add(request);
            var json = JsonSerializer.Serialize(new { plans }, JsonSerializerOptions.Web);
            return Task.FromResult(new AiJsonResponse(json, new AiUsage(10, 10, 0, TimeSpan.Zero)));
        }
    }

    private HttpClient AiClient(ScriptedAi ai) => _factory.WithWebHostBuilder(builder =>
        builder.ConfigureServices(services =>
        {
            services.RemoveAll<IAiClient>();
            services.AddSingleton<IAiClient>(ai);
            services.RemoveAll<IPlanService>();
            services.AddScoped<IPlanService, AiPlanService>();
        })).CreateClient();

    [Fact]
    public async Task Filtered_promotions_neither_reach_the_model_nor_survive_invented_stops()
    {
        var closed = Bar(9311, 10, true);
        closed.OpeningHours[0].Closes = new(20, 0);
        var unpriced = Bar(9312, 10, true);
        unpriced.MinSpend = null;
        var far = Bar(9313, 10, true);
        far.Latitude = 51;
        var dinner = Bar(9314, 10, true);
        dinner.Category = VenueCategory.Restaurant;
        var noHours = Bar(9315, 10, true);
        noHours.OpeningHours.Clear();
        var monday = Bar(9316, 10, true);
        monday.OpeningHours[0].Day = DayOfWeek.Monday;
        await InsertAsync(Bar(9301, 20), Bar(9302, 25), Bar(9310, 50.01m, true),
            closed, unpriced, far, dinner, noHours, monday);

        var ai = new ScriptedAi(
            new AiPlan("One", "", [new(9310, At(20), At(21)), new(9301, At(21), At(22))]),
            new AiPlan("Two", "", [new(9311, At(20), At(21)), new(9302, At(22), At(23))]));
        using var client = AiClient(ai);
        using var response = await GenerateAsync(client);
        var plans = await ReadPlansAsync(response);
        Assert.Equal(["9301", "9302"], plans.SelectMany(Ids));
        Assert.Equal([40m, 50m], plans.Select(p => p.GetProperty("estimatedTotalCost").GetDecimal()));
        using var input = JsonDocument.Parse(Assert.Single(ai.Requests).Input);
        Assert.Equal([9301, 9302], input.RootElement.GetProperty("venues").EnumerateArray()
            .Select(v => v.GetProperty("id").GetInt32()));
    }

    [Fact]
    public async Task Only_the_earliest_valid_promotion_survives_per_plan_and_repaired_totals_are_repriced()
    {
        var late = Bar(9302, 30, true);
        late.OpeningHours[0].Opens = new(23, 30);
        late.OpeningHours[0].Closes = new(1, 0);
        await InsertAsync(Bar(9301, 20), late, Bar(9303, 30, true));
        var ai = new ScriptedAi(
            // Reversed input order. The earlier valid promotion wins.
            new AiPlan("Early", "", [new(9302, At(24), At(25)), new(9303, At(21), At(22)), new(9301, At(20), At(21))]),
            // The first attempt at 9302 is closed. The overnight visit is trimmed to the Friday slot.
            new AiPlan("Late", "", [new(9302, At(20), At(21)), new(9302, At(23), At(26)), new(9303, At(25), At(26))]),
            new AiPlan("Ordinary", "", [new(9301, At(21), At(22))]));
        using var client = AiClient(ai);
        using var response = await GenerateAsync(client);
        var plans = await ReadPlansAsync(response, "9302", "9303");
        Assert.Equal(["9301", "9303"], Ids(plans[0]));
        Assert.Equal(["9302"], Ids(plans[1]));
        Assert.Equal(["9301"], Ids(plans[2]));
        Assert.Equal([100m, 60m, 40m], plans.Select(p => p.GetProperty("estimatedTotalCost").GetDecimal()));
        var overnight = plans[1].GetProperty("items")[0];
        Assert.Equal(Start.AddHours(3.5), overnight.GetProperty("startTime").GetDateTimeOffset());
        Assert.Equal(Start.AddHours(5), overnight.GetProperty("endTime").GetDateTimeOffset());
        Assert.Single(ai.Requests);
    }

    [Fact]
    public async Task An_extra_cent_per_person_fails_on_both_attempts_even_after_promotion_repair()
    {
        await InsertAsync(Bar(9301, 20), Bar(9302, 30.01m, true), Bar(9303, 10, true));
        var ai = new ScriptedAi(
            new AiPlan("Too expensive", "", [new(9301, At(20), At(21)), new(9302, At(21), At(22)), new(9303, At(22), At(23))]),
            new AiPlan("Affordable", "", [new(9301, At(20), At(21))]));
        using var client = AiClient(ai);
        using var response = await GenerateAsync(client);
        Assert.Equal(HttpStatusCode.BadGateway, response.StatusCode);
        var problem = await response.Content.ReadFromJsonAsync<JsonElement>();
        Assert.Contains("budget", problem.GetProperty("title").GetString());
        Assert.Equal(AiPlanService.MaxAttempts, ai.Requests.Count);
    }

    [Fact]
    public async Task Missing_transport_or_an_oversized_group_is_rejected_before_planning()
    {
        await InsertAsync(Bar(9301, 20), Bar(9302, 20, true));
        var ai = new ScriptedAi();
        using var client = AiClient(ai);
        using var noTransport = await GenerateAsync(client, transport: []);
        using var tooMany = await GenerateAsync(client, size: PreferenceRules.MaxGroupSize + 1);
        Assert.Equal(HttpStatusCode.BadRequest, noTransport.StatusCode);
        Assert.Equal(HttpStatusCode.BadRequest, tooMany.StatusCode);
        Assert.Empty(ai.Requests);
    }
}
