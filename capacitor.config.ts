import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'com.mybeforeafter.app',
  appName: 'My Before After',
  webDir: 'dist',
  server: {
    androidScheme: 'https'
  }
};

export default config;
