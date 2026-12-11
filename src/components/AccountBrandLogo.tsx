import React, { useEffect, useState } from 'react';
import { Building2, CreditCard, Landmark, Smartphone, Wallet } from 'lucide-react';
import type { AccountType } from '../types';
import { getAccountBrandTheme, type AccountBrandId } from '../utils/accountBrandTheme';

interface AccountBrandLogoProps {
  accountName: string;
  accountType?: AccountType;
  /** 'card' / 44 -> h-11 min-w-[44px] max-w-[84px]; 'mini' / 20 / 18 -> h-5 w-5 */
  size?: 'card' | 'mini' | 18 | 20 | 24 | 28 | 44;
  className?: string;
}

function FallbackAccountIcon({
  brandId,
  accountType,
  className,
}: {
  brandId: AccountBrandId;
  accountType?: AccountType;
  className: string;
}) {
  if (brandId === 'cash' || accountType === 'cash') {
    return <Wallet className={className} aria-hidden="true" />;
  }
  if (
    brandId === 'easypaisa' ||
    brandId === 'jazzcash' ||
    brandId === 'upaisa' ||
    brandId === 'sadapay' ||
    brandId === 'nayapay' ||
    accountType === 'mobile_wallet'
  ) {
    return <Smartphone className={className} aria-hidden="true" />;
  }
  if (brandId === 'raqami' || brandId === 'hbl' || accountType === 'bank') {
    return <Landmark className={className} aria-hidden="true" />;
  }
  if (accountType === 'card') {
    return <CreditCard className={className} aria-hidden="true" />;
  }
  return <Building2 className={className} aria-hidden="true" />;
}

export const AccountBrandLogo: React.FC<AccountBrandLogoProps> = ({
  accountName,
  accountType,
  size = 'card',
  className = '',
}) => {
  const brand = getAccountBrandTheme(accountName, accountType);
  const [imgError, setImgError] = useState(false);

  useEffect(() => {
    setImgError(false);
  }, [brand.logoUrl]);

  const isCardSize = size === 'card' || size === 44;
  const showImage = Boolean(brand.logoUrl) && !imgError;

  if (isCardSize) {
    return (
      <span
        className={`h-11 min-w-[44px] max-w-[84px] px-1.5 py-1 rounded-xl bg-white border border-slate-200/80 shadow-sm flex items-center justify-center shrink-0 overflow-hidden ${className}`}
      >
        {showImage ? (
          <img
            src={brand.logoUrl!}
            alt={accountName}
            onError={() => setImgError(true)}
            className="max-h-full max-w-full object-contain"
          />
        ) : (
          <span style={{ color: brand.primaryColor }} className="inline-flex items-center justify-center">
            <FallbackAccountIcon
              brandId={brand.id}
              accountType={accountType}
              className="w-5 h-5"
            />
          </span>
        )}
      </span>
    );
  }

  return (
    <span
      className={`h-5 w-5 p-0.5 rounded-md bg-white border border-slate-200/80 flex items-center justify-center shrink-0 overflow-hidden ${className}`}
    >
      {showImage ? (
        <img
          src={brand.logoUrl!}
          alt={accountName}
          onError={() => setImgError(true)}
          className="max-h-full max-w-full object-contain"
        />
      ) : (
        <span style={{ color: brand.primaryColor }} className="inline-flex items-center justify-center">
          <FallbackAccountIcon
            brandId={brand.id}
            accountType={accountType}
            className="w-3.5 h-3.5"
          />
        </span>
      )}
    </span>
  );
};
