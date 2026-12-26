import TitleBar from "@/components/layout/title-bar";
import { Visuals } from "@/components/layout/visuals";

export default function Page() {
  return (
    <main className="h-dvh w-full">
      {/* @hiaaryan: The title bar lies over the page, so the window is moved by this strip. */}
      <div data-tauri-drag-region className="fixed inset-x-0 top-0 z-10 h-16" />
      <TitleBar name="Wora Scope" loading />
      <Visuals />
    </main>
  );
}
