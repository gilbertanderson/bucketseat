import type { Preview } from '@storybook/react-vite';
import CssBaseline from '@mui/material/CssBaseline';
import { ThemeProvider } from '@mui/material/styles';
import { useEffect, type ReactNode } from 'react';
import '@fontsource/inter/400.css';
import '@fontsource/inter/500.css';
import '@fontsource/inter/600.css';
import '@fontsource/space-grotesk/600.css';
import '@fontsource/space-grotesk/700.css';
import '@fontsource/ibm-plex-mono/400.css';
import '@fontsource/ibm-plex-mono/500.css';
import '../src/design/theme.css';
import '../src/components/components.css';
import '../src/design/spatialHud.css';
import './design-system.css';
import { getMuiTheme, type ColorMode } from '../src/design/muiTheme';

/** Light/dark and Editorial/HUD surface come from the toolbar; both CSS tokens and MUI ThemeProvider follow. */
function Mode({ mode, surface, children }: { mode: ColorMode; surface: 'editorial' | 'hud'; children: ReactNode }) {
  useEffect(() => {
    document.documentElement.setAttribute('data-theme', mode);
    document.documentElement.setAttribute('data-surface', surface);
  }, [mode, surface]);
  return (
    <ThemeProvider theme={getMuiTheme(mode)}>
      <CssBaseline />
      <div className="sb-stage">{children}</div>
    </ThemeProvider>
  );
}

const preview: Preview = {
  globalTypes: {
    theme: {
      description: 'Color scheme',
      toolbar: { title: 'Theme', items: ['light', 'dark'], dynamicTitle: true },
    },
    surface: {
      description: 'Visual surface',
      toolbar: { title: 'Surface', items: ['editorial', 'hud'], dynamicTitle: true },
    },
  },
  initialGlobals: { theme: 'light', surface: 'editorial' },
  decorators: [
    (Story, ctx) => (
      <Mode
        mode={(ctx.globals.theme as ColorMode) ?? 'light'}
        surface={(ctx.globals.surface as 'editorial' | 'hud') ?? 'editorial'}
      >
        <Story />
      </Mode>
    ),
  ],
};

export default preview;
