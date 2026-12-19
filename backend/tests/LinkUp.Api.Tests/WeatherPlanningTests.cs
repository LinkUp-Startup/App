using System.Net;
using System.Net.Http.Json;
using System.Text.Json;
using LinkUp.Api.Ai;
using LinkUp.Api.Data.Entities;
using LinkUp.Api.Dtos;
using LinkUp.Api.Planning;
using LinkUp.Api.Services;
using Microsoft.AspNetCore.TestHost;
using Microsoft.AspNetCore.WebUtilities;
using Microsoft.Extensions.DependencyInjection;
using static LinkUp.Api.Tests.PlanTestData;

namespace LinkUp.Api.Tests;

// PostgreSQL and the real generation endpoint. Only the two external dependencies are scripted.
public sealed class WeatherPlanningTests : IDisposable
{
    private readonly AuthApiFactory _factory = new() { UseRealForecastService = true };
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
        using var client = await CreateClient(model, services =>
            services.AddSingleton<IWeatherForecastService>(forecast), venues);
        return await Request(client);
    }

    private async Task<HttpClient> CreateClient(Model? model, Action<IServiceCollection> configure, params Venue[] venues)
    {
        await _factory.WithDbAsync(db =>
        {
            db.Venues.AddRange(venues);
            return db.SaveChangesAsync();
        });
        return _factory.WithWebHostBuilder(builder => builder.ConfigureTestServices(services =>
        {
            configure(services);
            if (model is null) services.AddScoped<IPlanService, StubPlanService>();
            else
            {
                services.AddSingleton<IAiClient>(model);
                services.AddScoped<IPlanService, AiPlanService>();
            }
        })).CreateClient();
    }

    private static Task<HttpResponseMessage> Request(HttpClient client, int size = 2, string[]? transport = null) =>
        client.PostAsJsonAsync("/api/plans/generate", new
        {
            preferences = new
            {
                budgetPerPerson = 30, groupSize = size, activities = new[] { "drinks" },
                startTime = Start, endTime = End, maxDistanceKm = 1,
                startLocation = new { latitude = 50, longitude = 0.62 },
                transport = transport ?? ["walking"]
            }
        });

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

    // Six elapsed hours ending at 21:00 through 02:00 Madrid time, requested several days in advance.
    private static HttpResponseMessage ProviderNight(params double?[] amounts) => new()
    {
        Content = JsonContent.Create(new
        {
            hourly = new
            {
                time = Enumerable.Range(1, 6).Select(i => Start.AddHours(i).ToUnixTimeSeconds()),
                temperature_2m = new double?[] { 18, 18, 16, 16, 12, 12 },
                precipitation_probability = new[] { 0, 0, 0, 0, 50, 70 },
                precipitation = amounts,
                weather_code = new[] { 0, 0, 2, 2, 3, 3 }
            }
        })
    };

    private Task<HttpClient> WithProvider(Model model, ForecastClock clock, ForecastHandler handler, params Venue[] venues) =>
        CreateClient(model, services =>
        {
            services.AddSingleton<TimeProvider>(clock);
            services.AddHttpClient(nameof(OpenMeteoClient)).ConfigurePrimaryHttpMessageHandler(() => handler);
        }, venues);

    [Fact]
    public async Task Cached_dry_night_then_outage_then_rain_changes_both_actual_stops_and_forecasts()
    {
        var clock = new ForecastClock(Start.AddDays(-3));
        var provider = new ForecastHandler(_ => Task.FromResult(ProviderNight(0, 0, 0, 0, 0, 0)));
        AiPlan[] proposals =
        [
            new("Patio", "", [new(9101, At(24), At(26)), new(9102, At(22), At(24))]),
            new("Inside", "", [new(9103, At(20), At(22))])
        ];
        var model = new Model(proposals, proposals, proposals, proposals, proposals);
        using var client = await WithProvider(model, clock, provider, Bar(9101, VenueSetting.Outdoor, true),
            Bar(9102, VenueSetting.Indoor), Bar(9103, VenueSetting.IndoorAndOutdoor));

        async Task Check(bool patio, string? firstSummary, string? secondSummary)
        {
            using var response = await Request(client);
            var plans = await Plans(response);
            Assert.Equal(patio ? new[] { "9102", "9101" } : ["9102"], Ids(plans[0]));
            Assert.Equal(["9103"], Ids(plans[1]));
            Assert.Equal(firstSummary, plans[0].GetProperty("weatherSummary").GetString());
            Assert.Equal(secondSummary, plans[1].GetProperty("weatherSummary").GetString());
            Assert.Equal(patio, plans[0].GetProperty("items").EnumerateArray().Last()
                .GetProperty("venue").GetProperty("isPromoted").GetBoolean());
        }

        const string dry = "Forecast at planning · 14°C · Overcast";
        const string inside = "Forecast at planning · 18°C · Clear";
        await Check(true, dry, inside);
        var uri = Assert.Single(provider.Calls);
        Assert.Equal("https://api.open-meteo.com/v1/forecast", uri.GetLeftPart(UriPartial.Path));
        var query = QueryHelpers.ParseQuery(uri.Query);
        Assert.Equal("41.6164", query["latitude"].ToString());
        Assert.Equal("0.6236", query["longitude"].ToString());
        Assert.Equal("2026-10-30T20:00", query["start_hour"].ToString());
        Assert.Equal("2026-10-31T01:00", query["end_hour"].ToString());

        provider.Respond = _ => Task.FromResult(new HttpResponseMessage(HttpStatusCode.ServiceUnavailable));
        clock.Now = clock.Now.AddMinutes(29);
        await Check(true, dry, inside);
        Assert.Single(provider.Calls);
        clock.Now = clock.Now.AddMinutes(1);
        await Check(false, "Forecast (may be outdated) · 16°C · Partly cloudy",
            "Forecast (may be outdated) · 18°C · Clear");
        Assert.Equal(2, provider.Calls.Count);
        clock.Now = clock.Now.AddMinutes(90);
        await Check(false, null, null);
        Assert.Equal(3, provider.Calls.Count);
        provider.Respond = _ => Task.FromResult(ProviderNight(3, 3, 3, 3, 3, 3));
        clock.Now = clock.Now.AddMinutes(1);
        await Check(false, "Forecast at planning · 16°C · Rain expected", "Forecast at planning · 18°C · Rain expected");
        Assert.Equal(4, provider.Calls.Count);
        Assert.Equal(5, model.Calls.Count);
    }

    [Fact]
    public async Task After_midnight_light_then_heavy_rain_rejects_a_sponsored_stop_on_each_attempt()
    {
        var provider = new ForecastHandler(_ => Task.FromResult(ProviderNight(0, 0, 0, 0, 0.01, 12)));
        var model = new Model(
            [new("Before midnight", "", [new(9101, At(22), At(24))]),
             new("Overlaps by a minute", "", [new(9103, At(23), At(24, 1))])],
            [new("Still raining", "", [new(9103, At(25), At(26))]),
             new("Overnight", "", [new(9102, At(23), At(25)), new(9101, At(25), At(26))])]);
        using var client = await WithProvider(model, new ForecastClock(Start.AddDays(-2)), provider,
            Bar(9101, VenueSetting.Outdoor, true), Bar(9102, VenueSetting.Indoor), Bar(9103, VenueSetting.Outdoor, true));
        using var response = await Request(client);
        var plans = await Plans(response);
        Assert.Equal(2, model.Calls.Count);
        Assert.Single(provider.Calls);
        var patio = Assert.Single(plans[0].GetProperty("items").EnumerateArray());
        Assert.Equal("9101", patio.GetProperty("venue").GetProperty("id").GetString());
        Assert.Equal(Start.AddHours(4), patio.GetProperty("endTime").GetDateTimeOffset());
        Assert.Equal("Forecast at planning · 16°C · Partly cloudy", plans[0].GetProperty("weatherSummary").GetString());
        Assert.Equal(["9102"], Ids(plans[1]));
        Assert.Equal("Forecast at planning · 14°C · Rain expected", plans[1].GetProperty("weatherSummary").GetString());
    }

    [Fact]
    public async Task Missing_precipitation_blocks_unknown_and_outdoor_settings_without_a_false_dry_summary()
    {
        var provider = new ForecastHandler(_ => Task.FromResult(ProviderNight(0, 0, 0, 0, null, 0)));
        var model = new Model([new AiPlan("One", "", [new(9101, At(20), At(22)), new(9102, At(24), At(25))]),
            new("Two", "", [new(9103, At(21), At(22)), new(9104, At(24), At(26))])]);
        using var client = await WithProvider(model, new ForecastClock(Start.AddDays(-1)), provider,
            Bar(9101, null), Bar(9102, VenueSetting.Indoor), Bar(9103, VenueSetting.Outdoor),
            Bar(9104, VenueSetting.IndoorAndOutdoor));
        using var noTransport = await Request(client, transport: []);
        using var tooMany = await Request(client, PreferenceRules.MaxGroupSize + 1);
        Assert.Equal(HttpStatusCode.BadRequest, noTransport.StatusCode);
        Assert.Equal(HttpStatusCode.BadRequest, tooMany.StatusCode);
        Assert.Empty(provider.Calls);
        Assert.Empty(model.Calls);

        using var response = await Request(client);
        var plans = await Plans(response);
        Assert.Equal(["9102", "9104"], plans.SelectMany(Ids));
        Assert.All(plans, p => Assert.Equal(JsonValueKind.Null, p.GetProperty("weatherSummary").ValueKind));
        Assert.Single(provider.Calls);
    }

    [Fact]
    public async Task Weather_repair_does_not_skip_the_final_group_budget_check()
    {
        var second = Bar(9102, VenueSetting.Indoor);
        second.EntranceFee = 15.01m;
        AiPlan[] proposals =
        [
            new("Over budget", "", [new(9101, At(20), At(21)), new(9102, At(21), At(22)), new(9103, At(22), At(23))]),
            new("Affordable", "", [new(9101, At(20), At(21))])
        ];
        var model = new Model(proposals, proposals);
        using var response = await Generate(Mixed(), model, Bar(9101, VenueSetting.Indoor),
            second, Bar(9103, VenueSetting.Outdoor, true));
        Assert.Equal(HttpStatusCode.BadGateway, response.StatusCode);
        var problem = await response.Content.ReadFromJsonAsync<JsonElement>();
        Assert.Contains("budget", problem.GetProperty("title").GetString());
        Assert.Equal(AiPlanService.MaxAttempts, model.Calls.Count);
    }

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
