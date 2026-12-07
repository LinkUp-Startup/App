using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Metadata.Builders;

namespace LinkUp.Api.Data.Entities;

public sealed class PremiumPurchaseConfiguration : IEntityTypeConfiguration<PremiumPurchase>
{
    public void Configure(EntityTypeBuilder<PremiumPurchase> builder)
    {
        builder.ToTable("PremiumPurchases");
        builder.HasKey(p => p.CheckoutSessionId);
        builder.Property(p => p.CheckoutSessionId).HasMaxLength(255);
        builder.Property(p => p.Currency).HasMaxLength(3);
        builder.HasIndex(p => p.UserId);

        // PostgreSQL only stores UTC
        builder.Property(p => p.PaidAt).HasConversion(t => t.ToUniversalTime(), t => t);
        builder.Property(p => p.PremiumUntil).HasConversion(t => t.ToUniversalTime(), t => t);

        builder.HasOne<User>().WithMany().HasForeignKey(p => p.UserId).OnDelete(DeleteBehavior.Cascade);
    }
}
