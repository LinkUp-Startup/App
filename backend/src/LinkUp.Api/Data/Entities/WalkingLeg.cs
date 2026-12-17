using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Metadata.Builders;

namespace LinkUp.Api.Data.Entities;

// The walking route between two venues, as Google gave it (#380). Venues are a fixed set, so the same pairs come
// up again and again: each is looked up once and kept, and a plan only costs a lookup for pairs not seen before.
public sealed class WalkingLeg
{
    public int FromVenueId { get; set; }

    public int ToVenueId { get; set; }

    // The coordinates the route was asked for, rounded to about a metre ("41.61760,0.62000>41.62000,0.63000").
    // When a venue moves, its stored routes no longer match and are looked up again.
    public string Signature { get; set; } = "";

    public int DistanceMeters { get; set; }

    public int DurationSeconds { get; set; }

    // The path in Google's encoded polyline format (precision 5), which the app decodes to draw the line.
    public string EncodedPolyline { get; set; } = "";

    // When Google was asked. Also what the daily lookup limit counts, so it holds across restarts.
    public DateTimeOffset FetchedAt { get; set; }
}

public sealed class WalkingLegConfiguration : IEntityTypeConfiguration<WalkingLeg>
{
    public void Configure(EntityTypeBuilder<WalkingLeg> builder)
    {
        builder.ToTable("WalkingLegs", table =>
        {
            table.HasCheckConstraint("CK_WalkingLegs_Distance", "\"DistanceMeters\" >= 0");
            table.HasCheckConstraint("CK_WalkingLegs_Duration", "\"DurationSeconds\" >= 0");
        });

        // One route per direction between two venues.
        builder.HasKey(l => new { l.FromVenueId, l.ToVenueId });
        builder.Property(l => l.Signature).IsRequired().HasMaxLength(80);
        builder.Property(l => l.EncodedPolyline).IsRequired();
        // PostgreSQL only stores UTC
        builder.Property(l => l.FetchedAt).HasConversion(t => t.ToUniversalTime(), t => t).HasDefaultValueSql("now()");
        // "How many lookups were made today"
        builder.HasIndex(l => l.FetchedAt);

        builder.HasOne<Venue>().WithMany().HasForeignKey(l => l.FromVenueId).OnDelete(DeleteBehavior.Cascade);
        builder.HasOne<Venue>().WithMany().HasForeignKey(l => l.ToVenueId).OnDelete(DeleteBehavior.Cascade);
    }
}
