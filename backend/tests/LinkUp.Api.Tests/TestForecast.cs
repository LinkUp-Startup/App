using LinkUp.Api.Services;

namespace LinkUp.Api.Tests;

internal sealed class ForecastClock(DateTimeOffset now) : TimeProvider
{
    public DateTimeOffset Now { get; set; } = now;
    public override DateTimeOffset GetUtcNow() => Now;
}

internal sealed class ForecastHandler(Func<CancellationToken, Task<HttpResponseMessage>> respond) : HttpMessageHandler
{
    public List<Uri> Calls { get; } = [];
    public Func<CancellationToken, Task<HttpResponseMessage>> Respond { get; set; } = respond;

    protected override Task<HttpResponseMessage> SendAsync(HttpRequestMessage request, CancellationToken token)
    {
        Assert.Equal(HttpMethod.Get, request.Method);
        Calls.Add(request.RequestUri!);
        return Respond(token);
    }
}

internal sealed class TestForecast(ForecastStatus status = ForecastStatus.Fetched,
    Func<WeatherHour, WeatherHour?>? change = null) : IWeatherForecastService
{
    public List<(DateTimeOffset Start, DateTimeOffset End)> Calls { get; } = [];

    public Task<WeatherForecast> GetForecastAsync(DateTimeOffset start, DateTimeOffset end,
        CancellationToken cancellationToken = default)
    {
        cancellationToken.ThrowIfCancellationRequested();
        Calls.Add((start, end));
        var hours = new List<WeatherHour>();
        var from = start.AddTicks(-(start.UtcTicks % TimeSpan.TicksPerHour));
        for (; from < end; from = from.AddHours(1))
        {
            var hour = new WeatherHour(from.AddHours(1), 15, 0, 0, 0, 0, 0);
            if (change is null) hours.Add(hour);
            else if (change(hour) is { } value) hours.Add(value);
        }
        return Task.FromResult(new WeatherForecast("Lleida", start, end, status, start, hours));
    }
}
