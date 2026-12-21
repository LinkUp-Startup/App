using LinkUp.Api.Options;

namespace LinkUp.Api.Services;

/// <summary>
/// What the API remembers between photo requests (#411), in memory only: how many lookups were made at Google today,
/// and which venues Google had no photo for. A picture or a link to one is never kept, only these counts, so a restart
/// simply starts the day's count again.
/// </summary>
public sealed class PhotoLookupMemory(TimeProvider clock)
{
    private readonly object _gate = new();
    private readonly Dictionary<int, DateTimeOffset> _withoutPhoto = [];
    private DateOnly _day;
    private int _lookupsToday;

    /// <summary>Counts one lookup at Google, or says no when today's limit is used up.</summary>
    public bool TryTakeLookup(int limitPerDay)
    {
        var today = DateOnly.FromDateTime(clock.GetUtcNow().UtcDateTime);
        lock (_gate)
        {
            if (today != _day)
            {
                _day = today;
                _lookupsToday = 0;
            }

            if (_lookupsToday >= limitPerDay) return false;
            _lookupsToday++;
            return true;
        }
    }

    public bool HasNoPhoto(int venueId, TimeSpan rememberFor)
    {
        lock (_gate)
            return _withoutPhoto.TryGetValue(venueId, out var since) && clock.GetUtcNow() - since < rememberFor;
    }

    public void RememberNoPhoto(int venueId)
    {
        lock (_gate) _withoutPhoto[venueId] = clock.GetUtcNow();
    }
}
