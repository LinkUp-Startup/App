using System.ComponentModel.DataAnnotations;

namespace LinkUp.Api.Options;

/// <summary>
/// Walking routes between the stops of a plan, from the Google Routes API (#380). The key is a secret: set
/// <c>Routes__ApiKey</c> on the server (or <c>dotnet user-secrets set "Routes:ApiKey" ...</c> on a development
/// machine), never in a file in the repo and never in the app. Without a key the endpoint still answers from the
/// routes it has stored, and says clearly that it can't look up new ones.
/// </summary>
public sealed class RoutesOptions
{
    public const string SectionName = "Routes";

    /// <summary>A Google Cloud key limited to the Routes API. Not set means no lookups.</summary>
    public string? ApiKey { get; init; }

    [Required]
    public Uri BaseUrl { get; init; } = new("https://routes.googleapis.com/");

    /// <summary>One lookup waits at most this long for Google.</summary>
    [Range(1, 30)]
    public double TimeoutSeconds { get; init; } = 5;

    /// <summary>
    /// A stored route is used again for this long, then looked up again. Streets change slowly and the venues
    /// are a fixed set, so most requests cost nothing.
    /// </summary>
    [Range(1, 365)]
    public int RefreshAfterDays { get; init; } = 30;

    /// <summary>Most stops in one request; every extra stop is another lookup the first time.</summary>
    [Range(2, 12)]
    public int MaxStops { get; init; } = 8;

    /// <summary>
    /// Most Google lookups per UTC day for everyone together, counted from the routes stored today. Once it is
    /// used up the endpoint answers 503 and the app draws a straight line, so a bug or a crowd can't run up the
    /// bill. Raise it from Dokploy with <c>Routes__MaxGoogleCallsPerDay</c>.
    /// </summary>
    [Range(1, 1_000_000)]
    public int MaxGoogleCallsPerDay { get; init; } = 300;
}
