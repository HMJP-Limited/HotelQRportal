import { HotelBrandProvider } from '@hotelqr/auth-ui/brand';
import React from 'react';
import ReactDOM from 'react-dom/client';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { App } from './app.js';
import './styles.css';
import '@fontsource-variable/inter/wght.css';
import './auth-responsive.css';
import './administration/styles.css';

const queryClient = new QueryClient({
  defaultOptions: { queries: { staleTime: 15_000, refetchOnWindowFocus: false } },
});

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <QueryClientProvider client={queryClient}>
      <HotelBrandProvider portal="Super Admin">
        <App />
      </HotelBrandProvider>
    </QueryClientProvider>
  </React.StrictMode>,
);

import './administration/sidebar.css';

import './administration/header.css';
