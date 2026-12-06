using System.Globalization;
using System.Security.Cryptography;
using System.Text;

namespace LinkUp.Api.Billing;

/// <summary>
/// Checks the Stripe-Signature header of a webhook: "t=&lt;unix time&gt;,v1=&lt;hex HMAC-SHA256 of "t.payload"&gt;",
/// signed with the endpoint's secret. Old timestamps are refused, so a captured request can't be replayed later.
/// </summary>
public static class StripeSignature
{
    public static bool IsValid(string payload, string? header, string secret, DateTimeOffset now, TimeSpan tolerance)
    {
        if (string.IsNullOrEmpty(header)) return false;

        long? timestamp = null;
        var signatures = new List<string>();
        foreach (var part in header.Split(','))
        {
            var pair = part.Split('=', 2);
            if (pair.Length != 2) continue;
            if (pair[0] == "t" && long.TryParse(pair[1], NumberStyles.None, CultureInfo.InvariantCulture, out var t))
                timestamp = t;
            else if (pair[0] == "v1")
                signatures.Add(pair[1]);
        }
        if (timestamp is null || signatures.Count == 0) return false;
        if (Math.Abs(now.ToUnixTimeSeconds() - timestamp.Value) > tolerance.TotalSeconds) return false;

        var expected = Sign(payload, timestamp.Value, secret);
        return signatures.Exists(signature => CryptographicOperations.FixedTimeEquals(
            Encoding.ASCII.GetBytes(signature), Encoding.ASCII.GetBytes(expected)));
    }

    /// <summary>The v1 signature Stripe sends for this payload and timestamp.</summary>
    public static string Sign(string payload, long timestamp, string secret)
    {
        var hash = HMACSHA256.HashData(
            Encoding.UTF8.GetBytes(secret),
            Encoding.UTF8.GetBytes(string.Create(CultureInfo.InvariantCulture, $"{timestamp}.{payload}")));
        return Convert.ToHexStringLower(hash);
    }
}
