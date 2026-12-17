using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Metadata.Builders;

namespace LinkUp.Api.Data.Entities;

public sealed class GroupPlanAnswerConfiguration : IEntityTypeConfiguration<GroupPlanAnswer>
{
    public void Configure(EntityTypeBuilder<GroupPlanAnswer> builder)
    {
        builder.ToTable("GroupPlanAnswers", table =>
            table.HasCheckConstraint("CK_GroupPlanAnswers_UpdatedAt", "\"UpdatedAt\" >= \"CreatedAt\""));

        // One answer per member per round. Also serves "the answers of round X".
        builder.HasKey(a => new { a.GroupPlanRoundId, a.UserId });
        // Removing a plan or an account removes its answers
        builder.HasIndex(a => a.PlanId);
        builder.HasIndex(a => a.UserId);

        builder.Property(a => a.CreatedAt).HasDefaultValueSql("now()");
        builder.Property(a => a.UpdatedAt).HasDefaultValueSql("now()");

        // The answers go with their round, with the plan they are about and with the account that gave them.
        builder.HasOne<GroupPlanRound>().WithMany().HasForeignKey(a => a.GroupPlanRoundId).OnDelete(DeleteBehavior.Cascade);
        builder.HasOne<Plan>().WithMany().HasForeignKey(a => a.PlanId).OnDelete(DeleteBehavior.Cascade);
        builder.HasOne<User>().WithMany().HasForeignKey(a => a.UserId).OnDelete(DeleteBehavior.Cascade);
    }
}
