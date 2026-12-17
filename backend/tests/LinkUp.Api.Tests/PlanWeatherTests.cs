using LinkUp.Api.Dtos;
using LinkUp.Api.Planning;
using LinkUp.Api.Services;
using static LinkUp.Api.Tests.PlanTestData;

namespace LinkUp.Api.Tests;

public sealed class PlanWeatherTests
{
    private static PlanItemDto Visit(DateTimeOffset start, DateTimeOffset end) =>
        new(new VenueDto("1", "Cafe", Activity.Drinks, "Street", 41, 0, 1), start, end, 5, 0);

    private static PlanDto Plan(params PlanItemDto[] visits) =>
        new("a", "Evening", "Drinks", visits, 5, 10, 0);

    private static WeatherForecast Night(params WeatherHour[] hours) =>
        new("Lleida", Start, End, ForecastStatus.Fetched, Start.AddHours(-2), hours);

    private static WeatherHour Hour(int offset, double? degrees, int? code = 0) =>
        new(Start.AddHours(offset).ToUniversalTime(), degrees, 0, 0, null, null, code);

    [Theory]
    [InlineData(0, "Clear")]
    [InlineData(1, "Mainly clear")]
    [InlineData(2, "Partly cloudy")]
    [InlineData(3, "Overcast")]
    [InlineData(45, "Foggy")]
    [InlineData(61, "Rain expected")]
    [InlineData(95, "Rain and thunderstorms expected")]
    [InlineData(71, "Snow expected")]
    [InlineData(42, "Dry")]
    [InlineData(null, "Dry")]
    public void Describes_conditions_without_exposing_provider_codes(int? code, string expected)
    {
        var plan = Plan(Visit(Start, Start.AddHours(1)));
        var result = PlanWeather.Apply(plan, Night(Hour(1, 15.5, code)));
        Assert.Equal($"Forecast at planning · 16°C · {expected}", result.WeatherSummary);
        Assert.Equal(plan, result with { WeatherSummary = null });
    }

    [Fact]
    public void Across_midnight_includes_rain_between_stops_but_ignores_hours_outside_the_itinerary()
    {
        var plan = Plan(Visit(Start.AddHours(1), Start.AddHours(2)), Visit(End.AddHours(-1), End));
        var forecast = Night(Hour(1, 40, 71), Hour(2, 16), Hour(3, 16), Hour(4, 13),
            Hour(5, 13) with { PrecipitationMm = 1 }, Hour(6, 13));
        Assert.Equal("Forecast at planning · 14°C · Rain expected", PlanWeather.Apply(plan, forecast).WeatherSummary);
    }

    [Fact]
    public void Partial_hours_include_both_sides_of_the_boundary_and_ignore_missing_temperatures()
    {
        var plan = Plan(Visit(Start.AddMinutes(50), Start.AddMinutes(70)));
        var forecast = Night(Hour(1, null, 71), Hour(2, -2.5, 61), Hour(3, 24));
        Assert.Equal("Forecast at planning · -3°C · Rain and snow expected",
            PlanWeather.Apply(plan, forecast).WeatherSummary);
    }

    [Fact]
    public void No_temperature_is_different_from_freezing()
    {
        var plan = Plan(Visit(Start, Start.AddHours(1)));
        Assert.Equal("Forecast at planning · Clear", PlanWeather.Apply(plan, Night(Hour(1, null))).WeatherSummary);
        Assert.Equal("Forecast at planning · 0°C · Clear", PlanWeather.Apply(plan, Night(Hour(1, 0))).WeatherSummary);
    }

    [Fact]
    public void Missing_misaligned_or_invalid_data_cannot_report_a_dry_plan()
    {
        var plan = Plan(Visit(Start, Start.AddHours(2))) with { WeatherSummary = "Previous forecast" };
        var one = Hour(1, 16);
        var two = Hour(2, 17);
        Assert.Null(PlanWeather.Apply(plan, Night(two)).WeatherSummary);
        Assert.Null(PlanWeather.Apply(plan, Night(one, one)).WeatherSummary);
        Assert.Null(PlanWeather.Apply(plan, Night(one, two with { PrecipitationMm = double.NaN })).WeatherSummary);
        Assert.Null(PlanWeather.Apply(plan, Night(one, two with { PrecipitationMm = -1 })).WeatherSummary);
        Assert.Null(PlanWeather.Apply(plan, Night(one, two) with { Status = ForecastStatus.Unavailable }).WeatherSummary);
        Assert.Null(PlanWeather.Apply(Plan(), Night(one)).WeatherSummary);
        Assert.Null(PlanWeather.Apply(Plan(Visit(Start, Start)), Night(one)).WeatherSummary);
        Assert.Null(PlanWeather.Apply(Plan(Visit(Start.AddDays(-1), Start)), Night(one)).WeatherSummary);
        Assert.Null(PlanWeather.Apply(Plan(Visit(End, End.AddDays(1))), Night(one)).WeatherSummary);
    }
}
