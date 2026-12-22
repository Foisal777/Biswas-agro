import { dbUsable } from "@/lib/db";
import { getEditablePageRecord } from "@/lib/page-content";
import {
  defaultAboutPageContent,
  defaultFarmPageContent,
  type AboutPageContent,
  type EditablePageSlug,
  type FarmPageContent,
} from "@/lib/page-content-model";
import { PageContentEditor } from "@/components/admin/page-content-editor";

export const dynamic = "force-dynamic";

export const metadata = {
  title: "খামার ও আমাদের পেজ",
  robots: { index: false, follow: false },
};

export default async function AdminPagesEditor({
  searchParams,
}: {
  searchParams: Promise<{ tab?: string }>;
}) {
  const { tab } = await searchParams;
  const initialTab: EditablePageSlug = tab === "about" ? "about" : "farm";

  let farmRecord: { content: FarmPageContent; updatedAt: string | null; isDefault: boolean } = {
    content: defaultFarmPageContent,
    updatedAt: null,
    isDefault: true,
  };
  let aboutRecord: { content: AboutPageContent; updatedAt: string | null; isDefault: boolean } = {
    content: defaultAboutPageContent,
    updatedAt: null,
    isDefault: true,
  };
  let dbReady = dbUsable();

  if (dbReady) {
    try {
      const [farmRes, aboutRes] = await Promise.all([
        getEditablePageRecord("farm"),
        getEditablePageRecord("about"),
      ]);
      farmRecord = {
        content: farmRes.content as FarmPageContent,
        updatedAt: farmRes.updatedAt,
        isDefault: farmRes.isDefault,
      };
      aboutRecord = {
        content: aboutRes.content as AboutPageContent,
        updatedAt: aboutRes.updatedAt,
        isDefault: aboutRes.isDefault,
      };
    } catch {
      dbReady = false;
    }
  }

  return (
    <PageContentEditor
      initialTab={initialTab}
      initialFarm={farmRecord}
      initialAbout={aboutRecord}
      dbReady={dbReady}
    />
  );
}
