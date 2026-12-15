using System.Net;
using System.Net.Http.Json;
using System.Text.Json;
using LinkUp.Api.Ai;
using LinkUp.Api.Data.Entities;
using LinkUp.Api.Planning;
using LinkUp.Api.Services;
using Microsoft.AspNetCore.TestHost;
using Microsoft.Extensions.DependencyInjection;
using static LinkUp.Api.Tests.PlanTestData;

namespace LinkUp.Api.Tests;

// PostgreSQL and the real generation endpoint. Only the two external dependencies are scripted.
public sealed class WeatherPlanningTests : IDisposable
{
    private readonly AuthApiFactory _factory = new();
    public void Dispose() => _factory.Dispose();

    private static Venue Bar(int id, VenueSetting? setting, bool promoted = false)
    {
        var venue = Venue(id, latitude: 50);
        venue.Setting = setting;
        venue.IsPromoted = promoted;
        venue.EntranceFee = 15;
        return venue;
    }

    private sealed class Model(params AiPlan[][] answers) : IAiClient
    {
        public List<AiJsonRequest> Calls { get; } = [];

        public Task<AiJsonResponse> CompleteJsonAsync(AiJsonRequest request, CancellationToken cancellationToken)
        {
            var plans = answers[Calls.Count];
            Calls.Add(request);
            return Task.FromResult(new AiJsonResponse(JsonSerializer.Serialize(new { plans }, JsonSerializerOptions.Web),
                new AiUsage(10, 10, 0, TimeSpan.Zero)));
        }
    }

    private async Task<HttpResponseMessage> Generate(TestForecast forecast, Model? model, params Venue[] venues)
    {
        await _factory.WithDbAsync(db =>
        {
            db.Venues.AddRange(venues);
            return db.SaveChangesAsync();
        });
        using var client = _factory.WithWebHostBuilder(builder => builder.ConfigureTestServices(services =>
        {
            services.AddSingleton<IWeatherForecastService>(forecast);
            if (model is null) services.AddScoped<IPlanService, StubPlanService>();
            else
            {
                services.AddSingleton<IAiClient>(model);
                services.AddScoped<IPlanService, AiPlanService>();
            }
        })).CreateClient();
        return await client.PostAsJsonAsync("/api/plans/generate", new
        {
            preferences = new
            {
                budgetPerPerson = 30, groupSize = 2, activities = new[] { "drinks" },
                startTime = Start, endTime = End, maxDistanceKm = 1,
                startLocation = new { latitude = 50, longitude = 0.62 },
                transport = new[] { "walking" }
            }
        });
    }

    private static async Task<JsonElement[]> Plans(HttpResponseMessage response)
    {
        response.EnsureSuccessStatusCode();
        var body = await response.Content.ReadFromJsonAsync<JsonElement>();
        var plans = body.GetProperty("plans").EnumerateArray().ToArray();
        Assert.Equal(2, plans.Length);
        foreach (var plan in plans)
        {
            var items = plan.GetProperty("items").EnumerateArray().ToArray();
            Assert.NotEmpty(items);
            Assert.Equal(30m * items.Length, plan.GetProperty("estimatedTotalCost").GetDecimal());
            Assert.InRange(items.Length, 1, 2);
            Assert.InRange(items.Count(i => i.GetProperty("venue").GetProperty("isPromoted").GetBoolean()), 0, 1);
        }
        return plans;
    }

    private static string[] Ids(JsonElement plan) => plan.GetProperty("items").EnumerateArray()
        .Select(i => i.GetProperty("venue").GetProperty("id").GetString()!).ToArray();

    private static TestForecast Mixed() => new(ForecastStatus.Cached, h =>
        h.EndTime > Start.AddHours(2) && h.EndTime <= Start.AddHours(4) ? h with { ShowersMm = 1 } : h);

    [Fact]
    public async Task Cached_rain_filters_before_ranking_and_repairs_each_attempt_before_pricing()
    {
        var weather = Mixed();
        var onlyWet = Bar(9104, VenueSetting.Outdoor, true);
        onlyWet.OpeningHours[0].Opens = new(22, 0);
        onlyWet.OpeningHours[0].Closes = new(0, 0);
        var late = Bar(9103, VenueSetting.Outdoor, true);
        late.OpeningHours[0].Opens = new(0, 0);
        late.OpeningHours[0].Day = DayOfWeek.Saturday;
        var model = new Model(
            [new("First", "", [new(9101, At(21), At(22)), new(9102, At(22), At(23)), new(9104, At(23), At(24))]),
             new("Wet", "", [new(9101, At(22), At(23))])],
            [new("Still wet", "", [new(9101, At(23), At(24))]),
             new("After rain", "", [new(9103, At(23), At(25))])]);
        using var response = await Generate(weather, model,
            Bar(9101, VenueSetting.Outdoor, true), Bar(9102, VenueSetting.Indoor), late, onlyWet);
        var plans = await Plans(response);
        Assert.Equal(["9101", "9102"], Ids(plans[0]));
        Assert.Equal(["9103"], Ids(plans[1]));
        Assert.Equal("Forecast at planning · 15°C · Rain expected", plans[0].GetProperty("weatherSummary").GetString());
        Assert.Equal("Forecast at planning · 15°C · Clear", plans[1].GetProperty("weatherSummary").GetString());
        Assert.Equal(Start.AddHours(4), plans[1].GetProperty("items")[0].GetProperty("startTime").GetDateTimeOffset());
        Assert.Equal((Start, End), Assert.Single(weather.Calls));
        Assert.Equal(2, model.Calls.Count);
        var input = JsonSerializer.Deserialize<JsonElement>(model.Calls[0].Input);
        Assert.Equal(2, input.GetProperty("dryWindows").GetArrayLength());
        var sent = input.GetProperty("venues").EnumerateArray().ToArray();
        Assert.Equal([9101, 9102, 9103], sent.Select(v => v.GetProperty("id").GetInt32()));
        Assert.True(sent[0].GetProperty("needsDryWeather").GetBoolean());
        Assert.False(sent[1].TryGetProperty("needsDryWeather", out _));
    }

    [Fact]
    public async Task Invalid_weather_on_both_attempts_fails_with_the_existing_generation_error()
    {
        var wet = new AiPlan("Wet", "", [new(9101, At(21, 59), At(23))]);
        var indoor = new AiPlan("Indoor", "", [new(9102, At(22), At(23))]);
        var model = new Model([wet, indoor], [wet, indoor]);
        using var response = await Generate(Mixed(), model, Bar(9101, VenueSetting.Outdoor), Bar(9102, VenueSetting.Indoor));
        Assert.Equal(HttpStatusCode.BadGateway, response.StatusCode);
        Assert.Equal(AiPlanService.MaxAttempts, model.Calls.Count);
    }

    [Theory]
    [InlineData(ForecastStatus.Unavailable)]
    [InlineData(ForecastStatus.Stale)]
    [InlineData(ForecastStatus.Fetched)]
    public async Task Rain_or_unconfirmed_dry_weather_preserves_only_eligible_indoor_choices(ForecastStatus status)
    {
        var weather = new TestForecast(status, h => status == ForecastStatus.Fetched ? h with { RainMm = 1 } : h);
        var dear = Bar(9105, VenueSetting.Indoor);
        dear.EntranceFee = 31;
        var closed = Bar(9106, VenueSetting.Indoor);
        closed.OpeningHours.Clear();
        var dinner = Bar(9107, VenueSetting.Indoor);
        dinner.Category = VenueCategory.Restaurant;
        var far = Bar(9108, VenueSetting.Indoor);
        far.Latitude = 51;
        var model = new Model([new AiPlan("Inside", "", [new(9101, At(20), At(21)), new(9103, At(22), At(23))]),
            new("Both", "", [new(9102, At(20), At(21)), new(9104, At(22), At(23))])]);
        using var response = await Generate(weather, model, Bar(9101, VenueSetting.Outdoor, true), Bar(9102, null),
            Bar(9103, VenueSetting.Indoor), Bar(9104, VenueSetting.IndoorAndOutdoor), dear, closed, dinner, far);
        var plans = await Plans(response);
        Assert.Equal(["9103", "9104"], plans.SelectMany(Ids));
        var expected = status switch
        {
            ForecastStatus.Unavailable => null,
            ForecastStatus.Stale => "Forecast (may be outdated) · 15°C · Clear",
            _ => "Forecast at planning · 15°C · Rain expected"
        };
        Assert.All(plans, p => Assert.Equal(expected, p.GetProperty("weatherSummary").GetString()));
        var input = JsonSerializer.Deserialize<JsonElement>(Assert.Single(model.Calls).Input);
        Assert.Equal([9103, 9104], input.GetProperty("venues").EnumerateArray().Select(v => v.GetProperty("id").GetInt32()));
    }

    [Fact]
    public async Task Indoor_only_nights_also_use_one_forecast_for_both_plans()
    {
        var forecast = new TestForecast(change: h => h with { TemperatureCelsius = 11.6, WeatherCode = 2 });
        using var response = await Generate(forecast, null, Bar(9101, VenueSetting.Indoor),
            Bar(9102, VenueSetting.IndoorAndOutdoor));
        var plans = await Plans(response);
        Assert.Equal((Start, End), Assert.Single(forecast.Calls));
        Assert.All(plans, p => Assert.Equal("Forecast at planning · 12°C · Partly cloudy",
            p.GetProperty("weatherSummary").GetString()));
    }

    [Fact]
    public async Task No_safe_candidates_returns_explicit_422_without_calling_the_model()
    {
        var model = new Model();
        using var response = await Generate(new TestForecast(ForecastStatus.Unavailable), model,
            Bar(9101, VenueSetting.Outdoor), Bar(9102, null));
        Assert.Equal(HttpStatusCode.UnprocessableEntity, response.StatusCode);
        var body = await response.Content.ReadFromJsonAsync<JsonElement>();
        Assert.Equal(0, body.GetProperty("candidateCount").GetInt32());
        Assert.Contains("dry opening slot", body.GetProperty("detail").GetString());
        Assert.Empty(model.Calls);
    }

    [Fact]
    public async Task Stub_places_outdoor_stops_only_in_open_dry_parts_of_each_slot()
    {
        using var response = await Generate(Mixed(), null, Bar(9101, VenueSetting.Outdoor, true),
            Bar(9102, VenueSetting.Outdoor), Bar(9103, null));
        var plans = await Plans(response);
        Assert.Equal(["9101", "9102", "9103"], plans.SelectMany(Ids));
        foreach (var item in plans.SelectMany(p => p.GetProperty("items").EnumerateArray()))
        {
            var start = item.GetProperty("startTime").GetDateTimeOffset();
            var end = item.GetProperty("endTime").GetDateTimeOffset();
            Assert.True(end <= Start.AddHours(2) || start >= Start.AddHours(4));
            Assert.True(end > start);
        }
    }
}
