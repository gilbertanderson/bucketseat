import { createTheme, type Theme, type ThemeOptions } from '@mui/material/styles';
import { themeOptionsDark, themeOptionsLight } from './generated/theme.mui';

export type ColorMode = 'light' | 'dark';

function buildMuiTheme(mode: ColorMode): Theme {
  const generated = (mode === 'dark' ? themeOptionsDark : themeOptionsLight) as ThemeOptions;
  return createTheme({
    ...generated,
    palette: {
      mode,
      ...(generated.palette ?? {}),
    },
    shape: {
      borderRadius: 4, // matches design/tokens.json radius.sm
    },
    components: {
      MuiButton: {
        defaultProps: { disableElevation: true },
        styleOverrides: {
          root: {
            minHeight: 44, // WCAG 2.5.8 touch target from design/tokens.json size.touch
            textTransform: 'none',
            fontWeight: 600,
            borderRadius: 4,
          },
        },
        variants: [
          {
            props: { variant: 'contained', color: 'primary' },
            style: ({ theme }) => ({
              backgroundColor: theme.palette.text.primary,
              color: theme.palette.background.default,
              '&:hover': {
                backgroundColor: theme.palette.primary.main,
                color: theme.palette.primary.contrastText,
              },
            }),
          },
        ],
      },
      MuiChip: {
        styleOverrides: {
          root: {
            borderRadius: 4,
            fontWeight: 500,
          },
        },
      },
      MuiCard: {
        styleOverrides: {
          root: ({ theme }) => ({
            borderRadius: 12, // matches design/tokens.json radius.lg
            border: `1px solid ${theme.palette.divider}`,
            backgroundImage: 'none',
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
      MuiTab: {
        styleOverrides: {
          root: {
            minHeight: 44,
            textTransform: 'none',
            fontWeight: 600,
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
    },
  });
}

export const muiThemeLight = buildMuiTheme('light');
export const muiThemeDark = buildMuiTheme('dark');

export function getMuiTheme(mode: ColorMode): Theme {
  return mode === 'dark' ? muiThemeDark : muiThemeLight;
}
