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
import { useDeviceSettings } from "../parts/devices";
import { SeriesList } from "../parts/lists";

type SettingsScreenProps = {
  readonly bridge: ProgramBridge;
  readonly section?: SettingsSection;
};

/** Ayarlar (TASARIM section 3): the closed list of what is the program's own. */
const SettingsScreen: FC<SettingsScreenProps> = ({
  bridge,
  section = "company",
}) => {
  const { has } = useBooks();
  const navigation = useNavigation<Route>();
  const company = useCompanySettings();
  const devices = useDeviceSettings();
  const sections: SettingsPageSection<SettingsSection>[] = [
    {
      id: "company",
      label: "Firma",
      description: "Yazdırdığınız belgelerin başında görünür.",
      ...company,
    },
    ...(has("billing")
      ? ([
          {
            id: "series",
            label: "Belge serileri",
            description:
              "Numara, serinin üç harfi, yıl ve sıradan oluşur; belge kesildiğinde verilir.",
            content: <SeriesList />,
          },
        ] satisfies SettingsPageSection<SettingsSection>[])
      : []),
    { id: "devices", label: "Cihazlar", ...devices },
    {
      id: "transfer",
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
