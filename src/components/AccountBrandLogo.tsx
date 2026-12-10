import React from 'react';
import type { AccountType } from '../types';
import { getAccountBrandTheme, type AccountBrandId } from '../utils/accountBrandTheme';

interface AccountBrandLogoProps {
  accountName: string;
  accountType?: AccountType;
  /** Size in pixels: 44 for Account cards, 18 for inline table/pill badges, etc. */
  size?: 18 | 24 | 28 | 44;
  className?: string;
}

function BrandGlyphSvg({
  brandId,
  accountType,
  size,
}: {
  brandId: AccountBrandId;
  accountType?: AccountType;
  size: number;
}) {
  const radius = size >= 40 ? 11 : 10;

  switch (brandId) {
    case 'easypaisa':
      return (
        <svg
          width={size}
          height={size}
          viewBox="0 0 44 44"
          fill="none"
          aria-hidden="true"
          className="shrink-0"
        >
          <rect width="44" height="44" rx={radius} fill="#00A859" />
          {/* Subtle leaf highlight accent in top right */}
          <path
            d="M27 7C33.5 7 37 10.8 37 17.2C33.2 16.4 29.8 13.5 27 7Z"
            fill="#34D399"
            fillOpacity="0.45"
          />
          {/* Stylized white lowercase 'e' with leaf-wave crossbar */}
          <path
            d="M31.8 23.2C31.9 16.5 27.8 12.2 21.8 12.2C15.7 12.2 11.4 16.6 11.4 22.3C11.4 28.4 15.6 32.4 22.3 32.4C26.2 32.4 29.3 30.9 31.1 28.2L27.5 25.9C26.3 27.4 24.5 28.2 22.3 28.2C19.1 28.2 17.0 26.7 16.4 24.1H31.7C31.8 23.8 31.8 23.5 31.8 23.2ZM16.5 20.4C17.1 17.9 19.2 16.3 21.8 16.3C24.5 16.3 26.4 17.9 26.8 20.4H16.5Z"
            fill="#FFFFFF"
          />
          {/* Leaf wave tail */}
          <path
            d="M27.6 11.2C30.4 10.6 32.6 12.1 33.1 14.3C30.5 14.5 28.5 13.2 27.6 11.2Z"
            fill="#FFC72C"
          />
        </svg>
      );

    case 'jazzcash':
      return (
        <svg
          width={size}
          height={size}
          viewBox="0 0 44 44"
          fill="none"
          aria-hidden="true"
          className="shrink-0"
        >
          <rect width="44" height="44" rx={radius} fill="#D31118" />
          {/* Golden yellow swoosh arc */}
          <path
            d="M7 33.5C15.5 37.8 29.5 36.2 37.5 27.5C33.8 33.6 25.2 39.2 12.2 37.8C9.8 37.5 8.1 35.8 7 33.5Z"
            fill="#FFC72C"
          />
          <path
            d="M31.5 7.5C35.2 9.4 37.4 12.8 37.8 16.6C35.6 13.4 33.6 10.9 29.2 9.2L31.5 7.5Z"
            fill="#FFC72C"
            fillOpacity="0.9"
          />
          {/* Crisp white 'JC' monogram */}
          <path
            d="M16.2 13.5V24.2C16.2 26.4 14.9 27.7 12.8 27.7C11.4 27.7 10.2 27.1 9.5 26.1L11.5 23.6C11.9 24.1 12.3 24.4 12.8 24.4C13.3 24.4 13.6 24.0 13.6 23.3V13.5H16.2Z"
            fill="#FFFFFF"
          />
          <path
            d="M17.2 13.5H19.8V24.6C19.8 28.2 17.5 30.6 13.7 30.6C11.3 30.6 9.5 29.5 8.4 27.9L10.8 25.6C11.5 26.6 12.5 27.2 13.7 27.2C15.9 27.2 17.2 25.8 17.2 23.4V13.5Z"
            fill="#FFFFFF"
          />
          <path
            d="M29.4 30.6C24.7 30.6 21.4 27.1 21.4 22.0C21.4 16.9 24.7 13.4 29.4 13.4C32.2 13.4 34.4 14.6 35.7 16.6L32.8 18.6C32.0 17.4 30.8 16.7 29.4 16.7C26.7 16.7 25.0 18.9 25.0 22.0C25.0 25.2 26.7 27.3 29.4 27.3C30.9 27.3 32.2 26.6 33.0 25.3L35.9 27.3C34.5 29.4 32.3 30.6 29.4 30.6Z"
            fill="#FFFFFF"
          />
        </svg>
      );

    case 'upaisa':
      return (
        <svg
          width={size}
          height={size}
          viewBox="0 0 44 44"
          fill="none"
          aria-hidden="true"
          className="shrink-0"
        >
          <rect width="44" height="44" rx={radius} fill="#F37021" />
          {/* Subtle wave accent */}
          <path
            d="M0 31.5C11 28.5 20.5 36.2 31.5 32.8C36.6 31.2 40.6 28.8 44 26.8V36C44 40.4 40.4 44 36 44H8C3.6 44 0 40.4 0 36V31.5Z"
            fill="#1E293B"
            fillOpacity="0.22"
          />
          {/* Bold white 'U' */}
          <path
            d="M13.5 11.8H18.3V23.4C18.3 26.3 19.7 28.0 22.0 28.0C24.3 28.0 25.7 26.3 25.7 23.4V11.8H30.5V23.6C30.5 29.2 27.2 32.4 22.0 32.4C16.8 32.4 13.5 29.2 13.5 23.6V11.8Z"
            fill="#FFFFFF"
          />
        </svg>
      );

    case 'sadapay':
      return (
        <svg
          width={size}
          height={size}
          viewBox="0 0 44 44"
          fill="none"
          aria-hidden="true"
          className="shrink-0"
        >
          <rect width="44" height="44" rx={radius} fill="#FF6B57" />
          {/* Teal geometric corner accent */}
          <path
            d="M25 44L44 25V36C44 40.4 40.4 44 36 44H25Z"
            fill="#00BFA5"
          />
          {/* Dual-tone geometric S mark */}
          <path
            d="M29.4 16.5C29.4 13.2 26.5 11.2 22.2 11.2C17.4 11.2 14.3 13.7 14.3 17.3C14.3 21.0 17.3 22.6 21.8 23.5L23.5 23.9C25.5 24.3 26.3 25.0 26.3 26.1C26.3 27.6 24.7 28.5 22.1 28.5C19.6 28.5 18.0 27.6 17.4 26.0L13.4 27.6C14.5 30.8 17.7 32.8 22.2 32.8C27.4 32.8 30.7 30.1 30.7 26.0C30.7 22.2 27.8 20.6 23.2 19.7L21.5 19.3C19.5 18.9 18.7 18.2 18.7 17.1C18.7 15.8 20.1 15.0 22.1 15.0C24.1 15.0 25.3 15.8 25.7 17.1L29.4 16.5Z"
            fill="#FFFFFF"
          />
          <circle cx="31.5" cy="12.5" r="2.6" fill="#00BFA5" />
        </svg>
      );

    case 'nayapay':
      return (
        <svg
          width={size}
          height={size}
          viewBox="0 0 44 44"
          fill="none"
          aria-hidden="true"
          className="shrink-0"
        >
          <rect width="44" height="44" rx={radius} fill="#FF5722" />
          {/* Subtle top-left bevel sheen */}
          <path
            d="M0 10C0 4.5 4.5 0 10 0H34C22 3 8 15 0 28V10Z"
            fill="#FFFFFF"
            fillOpacity="0.12"
          />
          {/* Crisp geometric white 'N' */}
          <path
            d="M12.5 32.2V11.8H17.3L26.7 24.4V11.8H31.5V32.2H26.9L17.3 19.4V32.2H12.5Z"
            fill="#FFFFFF"
          />
        </svg>
      );

    case 'raqami':
      return (
        <svg
          width={size}
          height={size}
          viewBox="0 0 44 44"
          fill="none"
          aria-hidden="true"
          className="shrink-0"
        >
          <rect width="44" height="44" rx={radius} fill="#0B6E4F" />
          {/* Islamic geometric arch / mihrab frame in gold */}
          <path
            d="M9 37V19.5C9 12.8 15.2 8.2 22 6.8C28.8 8.2 35 12.8 35 19.5V37"
            stroke="#D4AF37"
            strokeWidth="2.2"
            strokeLinecap="round"
          />
          {/* Crisp white 'R' monogram */}
          <path
            d="M15.6 31.4V14.2H22.8C26.7 14.2 29.2 16.3 29.2 19.6C29.2 22.0 27.8 23.8 25.6 24.5L29.6 31.4H24.9L21.5 25.1H19.6V31.4H15.6ZM19.6 21.8H22.4C24.1 21.8 25.1 21.0 25.1 19.6C25.1 18.2 24.1 17.5 22.4 17.5H19.6V21.8Z"
            fill="#FFFFFF"
          />
          {/* Gold diamond dot */}
          <path d="M22 9.8L23.8 11.6L22 13.4L20.2 11.6L22 9.8Z" fill="#D4AF37" />
        </svg>
      );

    case 'hbl':
      return (
        <svg
          width={size}
          height={size}
          viewBox="0 0 44 44"
          fill="none"
          aria-hidden="true"
          className="shrink-0"
        >
          <rect width="44" height="44" rx={radius} fill="#008264" />
          <rect
            x="4"
            y="4"
            width="36"
            height="36"
            rx={Math.max(4, radius - 3)}
            stroke="#FFFFFF"
            strokeOpacity="0.22"
            strokeWidth="1.5"
          />
          <text
            x="22"
            y="26.5"
            textAnchor="middle"
            fill="#FFFFFF"
            fontSize="13.5"
            fontWeight="900"
            fontFamily="system-ui, -apple-system, sans-serif"
            letterSpacing="-0.5"
          >
            HBL
          </text>
          <rect x="11" y="30" width="22" height="2.4" rx="1.2" fill="#A7F3D0" />
        </svg>
      );

    case 'cash':
      return (
        <svg
          width={size}
          height={size}
          viewBox="0 0 44 44"
          fill="none"
          aria-hidden="true"
          className="shrink-0"
        >
          <rect width="44" height="44" rx={radius} fill="#15803D" />
          {/* Back banknote edge */}
          <path
            d="M11 14.5H33C34.1 14.5 35 15.4 35 16.5V17.5H9V16.5C9 15.4 9.9 14.5 11 14.5Z"
            fill="#BBF7D0"
            fillOpacity="0.45"
          />
          {/* Front banknote frame */}
          <rect x="8.5" y="17.5" width="27" height="15" rx="3" fill="#FFFFFF" />
          <rect
            x="11"
            y="20"
            width="22"
            height="10"
            rx="1.5"
            stroke="#15803D"
            strokeWidth="1.5"
            strokeOpacity="0.55"
          />
          <circle cx="22" cy="25" r="3.4" fill="#15803D" />
          <circle cx="14.2" cy="25" r="1.2" fill="#15803D" fillOpacity="0.6" />
          <circle cx="29.8" cy="25" r="1.2" fill="#15803D" fillOpacity="0.6" />
        </svg>
      );

    default: {
      const fill = accountType === 'card' ? '#334155' : '#0F766E';
      return (
        <svg
          width={size}
          height={size}
          viewBox="0 0 44 44"
          fill="none"
          aria-hidden="true"
          className="shrink-0"
        >
          <rect width="44" height="44" rx={radius} fill={fill} />
          {accountType === 'mobile_wallet' ? (
            <>
              <rect
                x="14.5"
                y="9.5"
                width="15"
                height="25"
                rx="3"
                stroke="#FFFFFF"
                strokeWidth="2.3"
              />
              <rect x="19" y="12.5" width="6" height="1.8" rx="0.9" fill="#FFFFFF" />
              <circle cx="22" cy="30" r="1.6" fill="#FFFFFF" />
            </>
          ) : accountType === 'card' ? (
            <>
              <rect
                x="9.5"
                y="13"
                width="25"
                height="18"
                rx="3"
                stroke="#FFFFFF"
                strokeWidth="2.3"
              />
              <rect x="10.5" y="18" width="23" height="3.2" fill="#FFFFFF" />
              <rect x="13.5" y="24.5" width="7" height="2.4" rx="1.2" fill="#99F6E4" />
            </>
          ) : (
            <>
              {/* Clean Bank pediment & columns */}
              <path
                d="M10.5 17.5L22 10.5L33.5 17.5H10.5Z"
                fill="#FFFFFF"
              />
              <rect x="12.5" y="19.5" width="3" height="10" rx="1" fill="#FFFFFF" />
              <rect x="20.5" y="19.5" width="3" height="10" rx="1" fill="#FFFFFF" />
              <rect x="28.5" y="19.5" width="3" height="10" rx="1" fill="#FFFFFF" />
              <rect x="10" y="30.8" width="24" height="2.8" rx="1.4" fill="#FFFFFF" />
            </>
          )}
        </svg>
      );
    }
  }
}

export const AccountBrandLogo: React.FC<AccountBrandLogoProps> = ({
  accountName,
  accountType,
  size = 44,
  className = '',
}) => {
  const brand = getAccountBrandTheme(accountName, accountType);
  return (
    <span
      className={`inline-flex items-center justify-center shrink-0 overflow-hidden ${
        size >= 40 ? 'rounded-xl shadow-xs' : 'rounded-[5px]'
      } ${className}`}
      style={{ width: size, height: size }}
    >
      <BrandGlyphSvg brandId={brand.id} accountType={accountType} size={size} />
    </span>
  );
};
