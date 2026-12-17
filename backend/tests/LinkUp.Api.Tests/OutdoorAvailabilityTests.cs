using LinkUp.Api.Data.Entities;
using LinkUp.Api.Planning;
using LinkUp.Api.Services;
using static LinkUp.Api.Tests.PlanTestData;

namespace LinkUp.Api.Tests;

public sealed class OutdoorAvailabilityTests
{
    private static Venue Patio()
    {
        var patio = Venue(1);
        patio.Setting = VenueSetting.Outdoor;
        return patio;
    }

    [Theory]
    [InlineData(0.01, null, null, null, 0)]
    [InlineData(0, 0.1, 0d, 0, 0)]
    [InlineData(0, 0d, 0.1, 0, 0)]
    [InlineData(0, null, null, 51, 0)]
    [InlineData(0, 0d, 0d, 61, 0)]
    [InlineData(0, 0d, 0d, 82, 0)]
    [InlineData(0, 0d, 0d, 95, 0)]
    [InlineData(0, 0d, 0d, 0, 100)]
    [InlineData(double.NaN, null, null, null, 0)]
    public async Task Wet_or_unknown_hour_blocks_only_weather_dependent_settings(
        double amount, double? rain, double? showers, int? code, int chance)
    {
        var weather = new TestForecast(change: h => h with
        {
            PrecipitationMm = amount, RainMm = rain, ShowersMm = showers,
            WeatherCode = code, PrecipitationProbabilityPercent = chance
        });
        var venue = Patio();
        var limits = await OutdoorAvailability.ForAsync(weather, [venue], Start, End, default);
        Assert.NotNull(limits);
        Assert.Empty(limits.Windows);
        Assert.False(limits.Allows(venue, Start, End));
        venue.Setting = null;
        Assert.False(limits.Allows(venue, Start, End));
        venue.Setting = VenueSetting.Indoor;
        Assert.True(limits.Allows(venue, Start, End));
        venue.Setting = VenueSetting.IndoorAndOutdoor;
        Assert.True(limits.Allows(venue, Start, End));
    }

    [Theory]
    [InlineData(ForecastStatus.Fetched)]
    [InlineData(ForecastStatus.Cached)]
    public async Task Zero_total_without_wet_signals_needs_no_restriction(ForecastStatus status)
    {
        var weather = new TestForecast(status, h => h with
        {
            RainMm = null, ShowersMm = null, WeatherCode = null, PrecipitationProbabilityPercent = 20
        });
        Assert.Null(await OutdoorAvailability.ForAsync(weather, [Patio()], Start.AddMinutes(5), End.AddMinutes(-5), default));
    }

    [Fact]
    public async Task Indoor_only_candidates_need_no_provider_request()
    {
        var venue = Venue(2);
        venue.Setting = VenueSetting.Indoor;
        var weather = new TestForecast();
        Assert.Null(await OutdoorAvailability.ForAsync(weather, [venue], Start, End, default));
        Assert.Empty(weather.Calls);
    }

    [Theory]
    [InlineData(true)]
    [InlineData(false)]
    public async Task Missing_or_wet_midnight_hour_cannot_be_bridged(bool missing)
    {
        var weather = new TestForecast(change: h =>
            h.EndTime != Start.AddHours(5) ? h : missing ? null : h with { PrecipitationMm = 1 });
        var patio = Patio();
        var from = Start.AddMinutes(15);
        var to = End.AddMinutes(-5);
        var limits = await OutdoorAvailability.ForAsync(weather, [patio], from, to, default);
        Assert.NotNull(limits);
        Assert.Equal(2, limits.Windows.Count);
        var midnight = Start.AddHours(4);
        Assert.True(limits.Allows(patio, from, midnight));
        Assert.False(limits.Allows(patio, midnight, midnight.AddMinutes(1)));
        Assert.False(limits.Allows(patio, from, to));
        Assert.True(limits.Allows(patio, midnight.AddHours(1), to));
        Assert.False(limits.Allows(patio, from.AddMinutes(-1), midnight));
        Assert.False(limits.Allows(patio, midnight.AddHours(1), End));
    }

    [Fact]
    public async Task Rain_in_the_second_repeated_hour_does_not_block_the_first()
    {
        var from = new DateTimeOffset(2026, 10, 25, 2, 0, 0, TimeSpan.FromHours(2));
        var repeat = from.AddHours(1).ToOffset(TimeSpan.FromHours(1));
        var to = repeat.AddHours(1);
        var weather = new TestForecast(change: h => h.EndTime == to ? h with { RainMm = 1 } : h);
        var patio = Patio();
        var limits = await OutdoorAvailability.ForAsync(weather, [patio], from, to, default);
        Assert.NotNull(limits);
        Assert.True(limits.Allows(patio, from, repeat));
        Assert.False(limits.Allows(patio, repeat, to));
    }
}
