import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { ReactNode, useEffect, useRef, useState } from "react";
import { BrowserRouter, Navigate, Route, Routes, useLocation, useNavigate } from "react-router-dom";
import { Loader2 } from "lucide-react";
import { Toaster as Sonner } from "@/components/ui/sonner";
import { Toaster } from "@/components/ui/toaster";
import { TooltipProvider } from "@/components/ui/tooltip";
import { AuthProvider } from "@/context/AuthContext";
import { RequireAuth } from "@/components/RequireAuth";
import AdminDashboard from "./pages/AdminDashboard.tsx";
import Auth from "./pages/Auth.tsx";
import Cart from "./pages/Cart.tsx";
import Index from "./pages/Index.tsx";
import MyOrders from "./pages/MyOrders.tsx";
import Notifications from "./pages/Notifications.tsx";
import NotFound from "./pages/NotFound.tsx";
import OrderConfirmation from "./pages/OrderConfirmation.tsx";
import RestaurantMenu from "./pages/RestaurantMenu.tsx";
import VendorApplication from "./pages/VendorApplication.tsx";
import VendorDashboard from "./pages/VendorDashboard.tsx";
import CampusAdminDashboard from "./pages/CampusAdminDashboard.tsx";
import ResetPassword from "./pages/ResetPassword.tsx";
import SetCampusAdminPassword from "./pages/SetCampusAdminPassword.tsx";
import JoinVendor from "./pages/JoinVendor.tsx";
import SetVendorPassword from "./pages/SetVendorPassword.tsx";
import { getDiscardedRoute, isRecoverableAppPath, LAST_APP_ROUTE_KEY } from "@/lib/routeRecovery";

const queryClient = new QueryClient();

const RootRoute = () => {
  const location = useLocation();
  const query = new URLSearchParams(location.search);

  if (query.has("token_hash") && query.get("type") === "invite") {
    return <Navigate to={{ pathname: "/set-password", search: location.search, hash: location.hash }} replace />;
  }

  return <Index />;
};

const RouteRecovery = ({ children }: { children: ReactNode }) => {
  const location = useLocation();
  const navigate = useNavigate();
  const [ready, setReady] = useState(false);
  const [wasDiscardedOrReloaded] = useState(() => {
    if (typeof document === "undefined") return false;
    const wasDiscarded = (document as Document & { wasDiscarded?: boolean }).wasDiscarded === true;
    const wasReloaded = performance.getEntriesByType("navigation")
      .some((entry) => (entry as PerformanceNavigationTiming).type === "reload");
    return wasDiscarded || wasReloaded;
  });
  const recoveryTarget = useRef<string | null>(null);
  const recoveryAttempted = useRef(false);

  useEffect(() => {
    if (recoveryAttempted.current) return;
    recoveryAttempted.current = true;

    try {
      const savedPath = sessionStorage.getItem(LAST_APP_ROUTE_KEY);
      const route = getDiscardedRoute(wasDiscardedOrReloaded, location.pathname, savedPath);
      if (route) {
        recoveryTarget.current = route;
        navigate(route, { replace: true });
      }
    } catch (error) {
      console.warn("Unable to restore the previous app route:", error);
    }
    setReady(true);
  }, [location.pathname, navigate, wasDiscardedOrReloaded]);

  useEffect(() => {
    if (!ready || (recoveryTarget.current && location.pathname === "/")) return;
    if (recoveryTarget.current === location.pathname) recoveryTarget.current = null;

    try {
      if (isRecoverableAppPath(location.pathname)) {
        sessionStorage.setItem(LAST_APP_ROUTE_KEY, location.pathname);
      } else {
        sessionStorage.removeItem(LAST_APP_ROUTE_KEY);
      }
    } catch (error) {
      console.warn("Unable to save the current app route:", error);
    }
  }, [location.pathname, ready]);

  if (!ready) {
    return <div className="flex min-h-screen items-center justify-center"><Loader2 className="h-6 w-6 animate-spin text-forest" /></div>;
  }
  return <>{children}</>;
};

const App = () => (
  <QueryClientProvider client={queryClient}>
    <TooltipProvider>
      <Toaster />
      <Sonner />
      <BrowserRouter>
        <AuthProvider>
          <RouteRecovery>
            <Routes>
              <Route path="/auth" element={<Auth />} />
              <Route path="/reset-password" element={<ResetPassword />} />
              <Route path="/set-password" element={<SetCampusAdminPassword />} />
              <Route path="/set-vendor-password" element={<SetVendorPassword />} />
              <Route path="/join-vendor" element={<JoinVendor />} />
              <Route path="/" element={<RootRoute />} />
              <Route path="/restaurant/:slug" element={<RequireAuth requireRole="student"><RestaurantMenu /></RequireAuth>} />
              <Route path="/cart" element={<RequireAuth requireRole="student"><Cart /></RequireAuth>} />
              <Route path="/order/:id" element={<RequireAuth requireRole="student"><OrderConfirmation /></RequireAuth>} />
              <Route path="/orders" element={<RequireAuth requireRole="student"><MyOrders /></RequireAuth>} />
              <Route path="/notifications" element={<RequireAuth requireRole="student"><Notifications /></RequireAuth>} />
              <Route path="/vendor-application" element={<RequireAuth><VendorApplication /></RequireAuth>} />
              <Route path="/vendor" element={<RequireAuth requireRole="vendor"><VendorDashboard /></RequireAuth>} />
              <Route path="/campus" element={<RequireAuth requireRole="campus_admin"><CampusAdminDashboard /></RequireAuth>} />
              <Route path="/admin" element={<RequireAuth requireRole="platform_admin"><AdminDashboard /></RequireAuth>} />
              <Route path="*" element={<NotFound />} />
            </Routes>
          </RouteRecovery>
        </AuthProvider>
      </BrowserRouter>
    </TooltipProvider>
  </QueryClientProvider>
);

export default App;
