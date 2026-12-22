import type { ProgramBridge } from "@handijitcom/app-kit";
import {
  BackupSettings,
  ExportSettings,
  ImportSettings,
  LICENSE_SECTION,
  LicenseSettingsSection,
  SampleSettings,
  useCompanySettings,
} from "@handijitcom/app-kit/program-react";
import { SettingsPage, useNavigation } from "@handijitcom/app-kit/react";
import type { SettingsPageSection } from "@handijitcom/app-kit/react";
import type { FC } from "react";

import { useBooks } from "../kit";
import type { Route, SettingsSection } from "../routes";
import {
  AccountGroupSettings,
  CashCategorySettings,
  PeriodSettings,
  ProductGroupSettings,
  QuickTextSettings,
  SeriesSettings,
  TagSettings,
  useAgingSettings,
  useInvoiceFormSettings,
  useLabelSettings,
  WarehouseSettings,
} from "./settings-sections";

type SettingsScreenProps = {
  readonly bridge: ProgramBridge;
  readonly section?: SettingsSection;
};

/** Ayarlar (TASARIM section 3): app-kit's sections, the engine's own above İçe aktarma. */
const SettingsScreen: FC<SettingsScreenProps> = ({
  bridge,
  section = "company",
}) => {
  const { has, term } = useBooks();
  const navigation = useNavigation<Route>();
  const company = useCompanySettings();
  const aging = useAgingSettings();
  const label = useLabelSettings();
  const invoiceForm = useInvoiceFormSettings();
  const sections: SettingsPageSection<SettingsSection>[] = [
    {
      id: "company",
      label: "Firma",
      description: "Yazdırdığınız belgelerin başında görünür.",
      ...company,
    },
    {
      id: "accounts",
      label: "Yaşlandırma",
      description: "Geciken borçlar bu gün sayılarına göre sütunlara ayrılır.",
      ...aging,
    },
    {
      id: "quick-texts",
      label: "Hazır açıklamalar",
      description: "Hızlı harekette tek dokunuşla ya da kısayoluyla gelir.",
      content: <QuickTextSettings />,
    },
    {
      id: "groups",
      label: "Cari grupları",
      content: <AccountGroupSettings />,
    },
    { id: "tags", label: "Etiketler", content: <TagSettings /> },
    ...(has("treasury")
      ? ([
          {
            id: "cash-categories",
            label: "Gelir ve gider türleri",
            description:
              "Giderlerin ve gelirlerin raporlarda toplandığı başlıklar.",
            content: <CashCategorySettings />,
          },
        ] satisfies SettingsPageSection<SettingsSection>[])
      : []),
    ...(has("billing")
      ? ([
          {
            id: "documents",
            label: "Belge serileri",
            description:
              "Numara, serinin üç harfi, yıl ve sıradan oluşur; belge kesildiğinde verilir.",
            content: <SeriesSettings />,
          },
          {
            id: "invoice-form",
            label: "Matbu fatura formu",
            description:
              "Bastırdığınız forma yazdırırken değerler kayıyorsa milimetre yazın; eksi değer sola ve yukarı kaydırır.",
            ...invoiceForm,
          },
        ] satisfies SettingsPageSection<SettingsSection>[])
      : []),
    ...(has("catalog")
      ? ([
          {
            id: "product-groups",
            label: "Ürün grupları",
            content: <ProductGroupSettings />,
          },
          {
            id: "warehouses",
            label: term("warehouse.plural"),
            content: <WarehouseSettings />,
          },
          { id: "labels", label: "Barkod etiketi", ...label },
        ] satisfies SettingsPageSection<SettingsSection>[])
      : []),
    { id: "period", label: "Dönem kilidi", content: <PeriodSettings /> },
    {
      id: "import",
      label: "İçe ve dışa aktarma",
      content: (
        <>
          <ImportSettings
            onStart={() => navigation.navigate({ view: "import" })}
          />
          <ExportSettings />
        </>
      ),
    },
    {
      id: "sample",
      label: "Örnek veri",
      content: <SampleSettings />,
    },
    {
      id: "backup",
      label: "Yedekleme",
      content: <BackupSettings bridge={bridge} />,
    },
    {
      id: LICENSE_SECTION,
      label: "Lisans",
      content: <LicenseSettingsSection />,
    },
  ];
  return (
    <SettingsPage<SettingsSection>
      sections={sections}
      current={section}
      onSelect={(next) =>
        navigation.replace({ view: "settings", section: next })
      }
    />
  );
};

export { SettingsScreen };
