import React from 'react'
import ReactDOM from 'react-dom/client'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { createBrowserRouter, RouterProvider } from 'react-router-dom'
import { LoginPage } from './pages/LoginPage'
import { ProjectListPage } from './pages/ProjectListPage'
import { ScriptPage } from './pages/ScriptPage'
import { ProjectWorkspacePage } from './pages/ProjectWorkspacePage'
import { UserManagementPage } from './pages/UserManagementPage'
import { ErrorBoundary } from './components/ErrorBoundary/ErrorBoundary'
import { AppLayout } from './components/Layout/AppLayout'
import './styles.css'

const queryClient = new QueryClient({
  defaultOptions: {
    queries: { refetchOnWindowFocus: false, staleTime: 3000 },
  },
})

const router = createBrowserRouter([
  { path: '/login', element: <LoginPage /> },
  {
    path: '/',
    element: <AppLayout />,
    children: [
      { index: true, element: <ProjectListPage /> },
      { path: 'projects/:projectId/script', element: <ScriptPage /> },
      { path: 'projects/:projectId/workspace', element: <ProjectWorkspacePage /> },
      { path: 'admin/users', element: <UserManagementPage /> },
    ],
  },
])

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <ErrorBoundary>
      <QueryClientProvider client={queryClient}>
        <RouterProvider router={router} />
      </QueryClientProvider>
    </ErrorBoundary>
  </React.StrictMode>,
)
