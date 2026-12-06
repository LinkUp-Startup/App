using LinkUp.Api.Options;
using Microsoft.Extensions.Options;

namespace LinkUp.Api.Billing;

public static class BillingServiceCollectionExtensions
{
    public static IServiceCollection AddBilling(this IServiceCollection services, IConfiguration configuration)
    {
        services.AddOptions<StripeOptions>()
            .Bind(configuration.GetSection(StripeOptions.SectionName))
            .ValidateDataAnnotations()
            .ValidateOnStart();

        services.AddHttpClient<IStripeClient, StripeClient>((provider, client) =>
            {
                client.BaseAddress = provider.GetRequiredService<IOptions<StripeOptions>>().Value.BaseUrl;
                client.Timeout = TimeSpan.FromSeconds(20);
            });
        services.AddScoped<IPremiumService, PremiumService>();
        return services;
    }
}
