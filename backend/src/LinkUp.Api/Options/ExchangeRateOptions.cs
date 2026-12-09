using System.ComponentModel.DataAnnotations;

namespace LinkUp.Api.Options;

/// <summary>
/// Where daily exchange rates come from and how long they are kept (#316). The default source is Frankfurter: free,
/// no API key, the European Central Bank's reference rates with euros as the base, updated each working day.
/// </summary>
public sealed class ExchangeRateOptions
{
    public const string SectionName = "ExchangeRates";

    [Required]
    public Uri BaseUrl { get; init; } = new("https://api.frankfurter.dev/v1/");

    /// <summary>Rates older than this are fetched again on the next request. The source changes once a day.</summary>
    [Range(1, 72)]
    public double RefreshAfterHours { get; init; } = 12;

    /// <summary>After a failed fetch, keep serving the stored rates this long before trying the source again.</summary>
    [Range(1, 1440)]
    public double RetryAfterFailureMinutes { get; init; } = 15;

    /// <summary>A request that needs a fetch waits at most this long for the source.</summary>
    [Range(1, 60)]
    public double TimeoutSeconds { get; init; } = 5;
}
