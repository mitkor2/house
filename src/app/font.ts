import localFont from 'next/font/local'

export const manrope = localFont({
  variable: '--font-manrope',
  display: 'swap',
  src: [
    { path: './fonts/ManropeBG-Regular.ttf', weight: '400' },
    { path: './fonts/ManropeBG-SemiBold.ttf', weight: '600' },
    { path: './fonts/ManropeBG-Bold.ttf', weight: '700' },
  ],
})
