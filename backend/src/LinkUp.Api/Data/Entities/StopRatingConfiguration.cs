using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Metadata.Builders;

namespace LinkUp.Api.Data.Entities;

public sealed class StopRatingConfiguration : IEntityTypeConfiguration<StopRating>
{
    public void Configure(EntityTypeBuilder<StopRating> builder)
    {
        builder.ToTable("StopRatings", table =>
        {
            table.HasCheckConstraint("CK_StopRatings_Position", "\"Position\" >= 0");
            table.HasCheckConstraint("CK_StopRatings_UpdatedAt", "\"UpdatedAt\" >= \"CreatedAt\"");
        });

        // One rating per stop of a plan per user. Also serves "the ratings of plan X for user Y".
        builder.HasKey(r => new { r.UserId, r.SourcePlanId, r.Position });
        // "What does user X think of venue Y": the ratings the planner reads
        builder.HasIndex(r => new { r.UserId, r.VenueId });

        // PostgreSQL only stores UTC
        builder.Property(r => r.CreatedAt).HasConversion(t => t.ToUniversalTime(), t => t).HasDefaultValueSql("now()");
        builder.Property(r => r.UpdatedAt).HasConversion(t => t.ToUniversalTime(), t => t).HasDefaultValueSql("now()");

        // Deleting an account deletes its ratings. A venue that is removed takes the opinions about it with it.
        builder.HasOne<User>().WithMany().HasForeignKey(r => r.UserId).OnDelete(DeleteBehavior.Cascade);
        builder.HasOne<Venue>().WithMany().HasForeignKey(r => r.VenueId).OnDelete(DeleteBehavior.Cascade);
    }
}
