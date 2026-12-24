import type { ProgramBridge } from "@handijitcom/app-kit";
import {
  BackupSettings,
  ExportSettings,
  ImportSettings,
  LICENSE_SECTION,
  LicenseSettingsSection,
  SampleSettings,
  useCompanySettings,
  useDocumentChoiceSettings,
} from "@handijitcom/app-kit/program-react";
import { SettingsPage, useNavigation } from "@handijitcom/app-kit/react";
import type {
  SettingsPageSection,
  SettingsSectionId,
} from "@handijitcom/app-kit/react";
import type { FC } from "react";

import { useBooks } from "../kit";
import type { Route } from "../routes";
import { useDeviceSettings } from "../parts/devices";
import { SeriesList } from "../parts/lists";

type SettingsScreenProps = {
  readonly bridge: ProgramBridge;
  readonly section?: SettingsSectionId;
};

/** Ayarlar (TASARIM section 3): the closed list of what is the program's own. */
const SettingsScreen: FC<SettingsScreenProps> = ({
  bridge,
  section = "company",
}) => {
  const { has } = useBooks();
  const navigation = useNavigation<Route>();
  const company = useCompanySettings();
  const documents = useDocumentChoiceSettings();
  const devices = useDeviceSettings();
  const sections: SettingsPageSection[] = [
    {
      id: "company",
      label: "Firma",
      description: "Yazdırdığınız belgelerin başında görünür.",
      ...company,
    },
    { id: "documents", ...documents },
    ...(has("billing")
      ? ([
          {
            id: "series",
            description:
              "Numara, serinin üç harfi, yıl ve sıradan oluşur; belge kesildiğinde verilir.",
            content: <SeriesList />,
          },
        ] satisfies SettingsPageSection[])
      : []),
    { id: "devices", ...devices },
    {
      id: "transfer",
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
      content: <SampleSettings />,
    },
    {
      id: "backup",
      content: <BackupSettings bridge={bridge} />,
    },
    {
      id: LICENSE_SECTION,
      content: <LicenseSettingsSection />,
    },
  ];
  return (
    <SettingsPage
      sections={sections}
      current={section}
      onSelect={(next) =>
        navigation.replace({ view: "settings", section: next })
      }
    />
  );
};

export { SettingsScreen };
