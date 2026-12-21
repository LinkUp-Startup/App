using LinkUp.Api.Data;
using LinkUp.Api.Options;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Options;

namespace LinkUp.Api.Services;

public abstract record VenuePhotoResult
{
    public sealed record Found(Uri Url, string? Credit) : VenuePhotoResult;

    /// <summary>The venue exists but has no photo: Google had none, or there is no key to look it up.</summary>
    public sealed record NoPhoto : VenuePhotoResult;

    public sealed record UnknownVenue : VenuePhotoResult;

    /// <summary>The lookups for today are used up, or Google could not be reached.</summary>
    public sealed record Unavailable : VenuePhotoResult;
}

/// <summary>
/// The photo of a venue (#411). Every request looks the venue up at Google (two requests) and answers with the link to
/// the picture on Google's servers. Google's terms don't allow keeping its pictures, so nothing is stored; the daily
/// limit and the clients' own caches keep the number of lookups down.
/// </summary>
public interface IVenuePhotoService
{
    Task<VenuePhotoResult> GetAsync(int venueId, CancellationToken cancellationToken);
}

public sealed class VenuePhotoService(
    AppDbContext db, IPhotoSource source, PhotoLookupMemory memory, IOptions<PlacesOptions> options,
    ILogger<VenuePhotoService> logger) : IVenuePhotoService
{
    public async Task<VenuePhotoResult> GetAsync(int venueId, CancellationToken cancellationToken)
    {
        var settings = options.Value;

        var venue = await db.Venues.AsNoTracking().Where(v => v.Id == venueId)
            .Select(v => new { v.Name, v.Address, v.Latitude, v.Longitude })
            .SingleOrDefaultAsync(cancellationToken);
        if (venue is null) return new VenuePhotoResult.UnknownVenue();
        if (string.IsNullOrWhiteSpace(settings.ApiKey)) return new VenuePhotoResult.NoPhoto();
        if (memory.HasNoPhoto(venueId, TimeSpan.FromHours(settings.RetryNoPhotoAfterHours)))
            return new VenuePhotoResult.NoPhoto();

        if (!memory.TryTakeLookup(settings.MaxLookupsPerDay))
        {
            logger.LogWarning("The daily limit of {Limit} photo lookups is used up.", settings.MaxLookupsPerDay);
            return new VenuePhotoResult.Unavailable();
        }

        PhotoLink? link;
        try
        {
            link = await source.FindAsync(venue.Name, venue.Address, venue.Latitude, venue.Longitude, cancellationToken);
        }
        catch (PhotoSourceException ex)
        {
            logger.LogWarning(ex, "No photo for venue {VenueId}: {Message}", venueId, ex.Message);
            return new VenuePhotoResult.Unavailable();
        }

        if (link is null)
        {
            memory.RememberNoPhoto(venueId);
            return new VenuePhotoResult.NoPhoto();
        }

        return new VenuePhotoResult.Found(link.Url, link.Credit);
    }
}
