import { Route, Routes } from "react-router-dom";
import { RequireAuth } from "./auth";
import { Layout } from "./components/Layout";
import { AddClaimPage } from "./pages/AddClaim";
import { CardPage } from "./pages/Card";
import { HomePage } from "./pages/Home";
import { NewTopicPage } from "./pages/NewTopic";
import { NotFound } from "./pages/NotFound";
import { ProfilePage } from "./pages/Profile";
import { SearchPage } from "./pages/Search";
import { SignInPage } from "./pages/SignIn";
import { TopicPage } from "./pages/Topic";
import { VerifyPage } from "./pages/Verify";

export function App() {
  return (
    <Routes>
      <Route path="/signin" element={<SignInPage />} />
      <Route path="/verify" element={<VerifyPage />} />
      <Route path="topics/:slug" element={<TopicPage />} />
      <Route element={<Layout />}>
        <Route index element={<HomePage />} />
        <Route path="search" element={<SearchPage />} />
        <Route path="topics/new" element={<RequireAuth><NewTopicPage /></RequireAuth>} />
        <Route path="topics/:slug/add" element={<RequireAuth><AddClaimPage /></RequireAuth>} />
        <Route path="cards/:id" element={<CardPage />} />
        <Route path="me" element={<RequireAuth><ProfilePage /></RequireAuth>} />
        <Route path="*" element={<NotFound />} />
      </Route>
    </Routes>
  );
}
