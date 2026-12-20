namespace LinkUp.Api.Services;

/// <summary>
/// What the route service keeps in memory about walks from a person's position (#380): the walk itself for a few
/// minutes, and how many Google lookups they caused today. A position is personal, so it is never written to the
/// database; this is the only place it lives, rounded, and it is gone after the time to live or a restart.
/// </summary>
public sealed class RouteLookupMemory(TimeProvider clock)
{
    private const int MaxEntries = 1000;

    private readonly object _lock = new();
    private readonly Dictionary<string, (FetchedLeg Leg, DateTimeOffset Until)> _walks = [];
    private DateOnly _day;
    private int _lookups;

    /// <summary>Lookups from positions made today (UTC), for the daily limit.</summary>
    public int LookupsToday
    {
        get
        {
            lock (_lock) return Today() == _day ? _lookups : 0;
        }
    }

    public void CountLookup()
    {
        lock (_lock)
        {
            if (Today() != _day) (_day, _lookups) = (Today(), 0);
            _lookups++;
        }
    }

    public bool TryGet(string key, out FetchedLeg leg)
    {
        lock (_lock)
        {
            if (_walks.TryGetValue(key, out var found) && found.Until > clock.GetUtcNow())
            {
                leg = found.Leg;
                return true;
            }
        }
        leg = null!;
        return false;
    }

    public void Set(string key, FetchedLeg leg, TimeSpan timeToLive)
    {
        lock (_lock)
        {
            var now = clock.GetUtcNow();
            if (_walks.Count >= MaxEntries)
            {
                foreach (var expired in _walks.Where(w => w.Value.Until <= now).Select(w => w.Key).ToList())
                    _walks.Remove(expired);
                if (_walks.Count >= MaxEntries) _walks.Clear();
            }
            _walks[key] = (leg, now + timeToLive);
        }
    }

    private DateOnly Today() => DateOnly.FromDateTime(clock.GetUtcNow().UtcDateTime);
}
