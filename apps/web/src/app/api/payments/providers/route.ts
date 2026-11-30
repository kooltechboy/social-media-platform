import { NextResponse } from 'next/server';
import { ProviderRegistry, isStripeFeatureEnabled } from '@caribbean/payments';

export const dynamic = 'force-dynamic';

export async function GET() {
  const registry = new ProviderRegistry();
  const stripeEnabled = isStripeFeatureEnabled();
  const providers = registry.listAllDefinitions();

  return NextResponse.json({
    success: true,
    providers: providers.map(({ id, name, capabilities, supportedCountries, supportedCurrencies, status }) => {
      const adapterConfigured = registry.has(id) ? registry.get(id).isConfigured : false;
      const isConfigured = adapterConfigured && (id !== 'stripe' || stripeEnabled);
      return {
        id,
        name,
        capabilities,
        supportedCountries,
        supportedCurrencies,
        status,
        isConfigured,
        isPrimary: id === 'paypal',
      };
    }),
  });
}
