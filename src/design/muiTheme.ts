import { createTheme, type Theme, type ThemeOptions } from '@mui/material/styles';
import { themeOptionsDark, themeOptionsLight } from './generated/theme.mui';

export type ColorMode = 'light' | 'dark';

/** Scarlet CTA fill used in both schemes so white labels stay above 4.5:1. */
const CTA = '#E1062C';
const CTA_HOVER = '#B80524';

function buildMuiTheme(mode: ColorMode): Theme {
  const generated = (mode === 'dark' ? themeOptionsDark : themeOptionsLight) as ThemeOptions;
  return createTheme({
    ...generated,
    palette: {
      mode,
      ...(generated.palette ?? {}),
    },
    shape: {
      borderRadius: 8, // matches design/tokens.json radius.sm
    },
    typography: {
      ...(generated.typography ?? {}),
      fontFamily: 'Inter, system-ui, -apple-system, sans-serif',
      h6: { fontWeight: 700, letterSpacing: '-0.02em' },
      button: { fontSize: '15px', fontWeight: 700, letterSpacing: '0.01em' },
    },
    components: {
      MuiButton: {
        defaultProps: { disableElevation: true },
        styleOverrides: {
          root: {
            minHeight: 44, // WCAG 2.5.8 touch target from design/tokens.json size.touch
            textTransform: 'none',
            fontWeight: 700,
            borderRadius: 8,
          },
        },
        variants: [
          {
            props: { variant: 'contained', color: 'primary' },
            style: {
              backgroundColor: CTA,
              color: '#FFFFFF',
              '&:hover': {
                backgroundColor: CTA_HOVER,
                color: '#FFFFFF',
              },
            },
          },
        ],
      },
      MuiChip: {
        styleOverrides: {
          root: {
            borderRadius: 8,
            fontWeight: 600,
          },
        },
      },
      MuiCard: {
        styleOverrides: {
          root: ({ theme }) => ({
            borderRadius: 12, // matches design/tokens.json radius.lg
            border: `1px solid ${theme.palette.divider}`,
            backgroundImage: 'none',
            boxShadow: 'none',
          }),
        },
      },
      MuiPaper: {
        styleOverrides: {
          root: {
            backgroundImage: 'none',
          },
        },
      },
      MuiAppBar: {
        styleOverrides: {
          root: {
            backgroundImage: 'none',
          },
        },
      },
      MuiTab: {
        styleOverrides: {
          root: {
            minHeight: 44,
            textTransform: 'none',
            fontWeight: 700,
          },
        },
      },
      MuiToggleButton: {
        styleOverrides: {
          root: {
            minHeight: 44,
            textTransform: 'none',
            fontWeight: 600,
          },
        },
      },
      MuiOutlinedInput: {
        styleOverrides: {
          root: {
            borderRadius: 8,
          },
        },
      },
    },
  });
}

export const muiThemeLight = buildMuiTheme('light');
export const muiThemeDark = buildMuiTheme('dark');

export function getMuiTheme(mode: ColorMode): Theme {
  return mode === 'dark' ? muiThemeDark : muiThemeLight;
}
