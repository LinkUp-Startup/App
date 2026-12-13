using System.Globalization;
using LinkUp.Api.Data;
using LinkUp.Api.Data.Entities;
using LinkUp.Api.Dtos;
using LinkUp.Api.Options;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Options;

namespace LinkUp.Api.Services;

public sealed class RouteService(
    AppDbContext db, IRouteSource source, IOptions<RoutesOptions> options, TimeProvider clock,
    ILogger<RouteService> logger) : IRouteService
{
    public async Task<RouteResult> GetWalkingRouteAsync(IReadOnlyList<int> venueIds, CancellationToken cancellationToken)
    {
        var settings = options.Value;
        if (Check(venueIds, settings) is { } problem) return Invalid(problem);

        var venues = await db.Venues.AsNoTracking()
            .Where(v => venueIds.Contains(v.Id))
            .ToDictionaryAsync(v => v.Id, cancellationToken);
        var unknown = venueIds.Where(id => !venues.ContainsKey(id)).Distinct().ToList();
        if (unknown.Count > 0)
            return Invalid($"These venues don't exist: {string.Join(", ", unknown)}.");

        var pairs = venueIds.Zip(venueIds.Skip(1), (from, to) => (From: venues[from], To: venues[to])).ToList();
        var fromIds = pairs.Select(p => p.From.Id).Distinct().ToList();
        var toIds = pairs.Select(p => p.To.Id).Distinct().ToList();
        var stored = await db.WalkingLegs
            .Where(l => fromIds.Contains(l.FromVenueId) && toIds.Contains(l.ToVenueId))
            .ToListAsync(cancellationToken);

        var now = clock.GetUtcNow();
        var staleBefore = now - TimeSpan.FromDays(settings.RefreshAfterDays);
        var legs = new RouteLegDto?[pairs.Count];
        var missing = new List<(int Index, Venue From, Venue To, string Signature, WalkingLeg? Old)>();
        for (var i = 0; i < pairs.Count; i++)
        {
            var (from, to) = pairs[i];
            var signature = Signature(from, to);
            var old = stored.FirstOrDefault(l => l.FromVenueId == from.Id && l.ToVenueId == to.Id);
            if (old is not null && old.Signature == signature && old.FetchedAt > staleBefore)
                legs[i] = ToDto(old);
            else
                missing.Add((i, from, to, signature, old));
        }

        if (missing.Count == 0) return new RouteResult.Done(legs!);

        // Past this point Google is asked, which costs money: the safeguards come first.
        if (string.IsNullOrWhiteSpace(settings.ApiKey))
            return new RouteResult.Unavailable("Walking routes are not set up on this server.");

        var midnight = new DateTimeOffset(now.UtcDateTime.Date, TimeSpan.Zero);
        var lookedUpToday = await db.WalkingLegs.CountAsync(l => l.FetchedAt >= midnight, cancellationToken);
        if (lookedUpToday + missing.Count > settings.MaxGoogleCallsPerDay)
        {
            logger.LogWarning("Route lookups stopped: {Today} made today, the limit is {Limit}",
                lookedUpToday, settings.MaxGoogleCallsPerDay);
            return new RouteResult.Unavailable("The daily limit of route lookups has been reached.");
        }

        RouteResult? failure = null;
        foreach (var (index, from, to, signature, old) in missing)
        {
            FetchedLeg fetched;
            try
            {
                fetched = await source.FetchAsync(
                    (from.Latitude, from.Longitude), (to.Latitude, to.Longitude), cancellationToken);
            }
            catch (RouteSourceException ex)
            {
                logger.LogWarning(ex, "Walking route from venue {From} to {To} could not be looked up", from.Id, to.Id);
                failure = new RouteResult.Unavailable("Walking routes could not be looked up right now.");
                break;
            }

            var leg = old ?? new WalkingLeg { FromVenueId = from.Id, ToVenueId = to.Id };
            leg.Signature = signature;
            leg.DistanceMeters = fetched.DistanceMeters;
            leg.DurationSeconds = fetched.DurationSeconds;
            leg.EncodedPolyline = fetched.EncodedPolyline;
            leg.FetchedAt = now;
            if (old is null) db.WalkingLegs.Add(leg);
            legs[index] = ToDto(leg);
        }

        // What was looked up is kept, also when a later lookup failed, so a retry only asks for the rest.
        try
        {
            await db.SaveChangesAsync(cancellationToken);
        }
        catch (DbUpdateException ex)
        {
            // Another request stored the same pair meanwhile. We have the route in hand, so this one is fine.
            logger.LogWarning(ex, "Walking routes could not be stored");
        }

        return failure ?? new RouteResult.Done(legs!);
    }

    private static Dictionary<string, string[]>? Check(IReadOnlyList<int> venueIds, RoutesOptions settings)
    {
        if (venueIds.Count < 2 || venueIds.Count > settings.MaxStops)
            return Problem($"Send between 2 and {settings.MaxStops} venues.");
        for (var i = 1; i < venueIds.Count; i++)
            if (venueIds[i] == venueIds[i - 1])
                return Problem("A stop can't follow itself; there is nowhere to walk.");
        return null;

        static Dictionary<string, string[]> Problem(string message) => new() { ["venueIds"] = [message] };
    }

    private static RouteResult.Invalid Invalid(string message) =>
        new(new Dictionary<string, string[]> { ["venueIds"] = [message] });

    private static RouteResult.Invalid Invalid(Dictionary<string, string[]> errors) => new(errors);

    private static string Signature(Venue from, Venue to) => string.Create(CultureInfo.InvariantCulture,
        $"{from.Latitude:0.00000},{from.Longitude:0.00000}>{to.Latitude:0.00000},{to.Longitude:0.00000}");

    private static RouteLegDto ToDto(WalkingLeg leg) =>
        new(leg.FromVenueId, leg.ToVenueId, leg.DistanceMeters, leg.DurationSeconds, leg.EncodedPolyline);
}
