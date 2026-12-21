using System.ComponentModel.DataAnnotations;

namespace LinkUp.Api.Options;

/// <summary>
/// Photos of the venues, from the Google Places API (#411). The key is a secret: set <c>Places__ApiKey</c> on the
/// server (or <c>dotnet user-secrets set "Places:ApiKey" ...</c> on a development machine), never in a file in the
/// repo and never in the app. Google's terms don't allow storing its pictures, so nothing is kept: each request looks
/// the venue up at Google (two requests) and the app is sent on to the picture on Google's servers. Without a key
/// every venue has no photo and the app shows a placeholder.
/// </summary>
public sealed class PlacesOptions
{
    public const string SectionName = "Places";

    /// <summary>A Google Cloud key allowed to use Places API (New). Not set means no lookups.</summary>
    public string? ApiKey { get; init; }

    [Required]
    public Uri BaseUrl { get; init; } = new("https://places.googleapis.com/");

    /// <summary>One request to Google waits at most this long.</summary>
    [Range(1, 60)]
    public double TimeoutSeconds { get; init; } = 10;

    /// <summary>The widest picture asked for, in pixels. Google resizes it, so a small one costs less data.</summary>
    [Range(100, 1600)]
    public int MaxWidthPx { get; init; } = 800;

    /// <summary>
    /// The place Google finds has to be this close to the venue (metres), or it is taken for another place and the
    /// venue gets no photo rather than a wrong one.
    /// </summary>
    [Range(20, 2000)]
    public int MaxDistanceMeters { get; init; } = 250;

    /// <summary>A venue Google had no photo for is looked up again after this many hours (kept in memory only).</summary>
    [Range(1, 720)]
    public int RetryNoPhotoAfterHours { get; init; } = 24;

    /// <summary>
    /// How long the app and any cache in between may keep the answer (the link to the picture), in minutes. Longer means
    /// fewer lookups at Google.
    /// </summary>
    [Range(1, 1440)]
    public int RedirectCacheMinutes { get; init; } = 60;

    /// <summary>
    /// Most venues looked up at Google per UTC day for everyone together (each one is two requests at Google), counted
    /// in memory so a restart starts again. Once it is used up the endpoint answers 503 and the app shows a placeholder,
    /// so a bug or a crowd can't run up the bill. Change it with <c>Places__MaxLookupsPerDay</c>.
    /// </summary>
    [Range(1, 100_000)]
    public int MaxLookupsPerDay { get; init; } = 200;
}
