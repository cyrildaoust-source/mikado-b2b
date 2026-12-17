import { getFormProps, useForm } from "@conform-to/react";
import { Form, useNavigation } from "react-router";
import { useT } from "../../i18n/react";
import { EMAIL_PATTERN } from "../../domain/form-messages";
import { parseInvitation } from "../../domain/invitation";
import { Button } from "../ui/button";
import { Input } from "../ui/input";
import { NativeSelect } from "../ui/native-select";
import { Champ } from "./Champ";

export default function InvitationForm({ count }: { count: number }) {
  const { t } = useT();
  const navigation = useNavigation();
  const creating = navigation.formData?.get("intent") === "create";
  const [invite, fields] = useForm({
    id: "acces-" + count,
    shouldValidate: "onBlur",
    shouldRevalidate: "onInput",
    onValidate: ({ formData }) => parseInvitation(formData),
  });
  return (
    <Form method="post" className="user-form" key={invite.id} {...getFormProps(invite)}>
      <Champ label="Prénom" requis erreur={fields.firstName.errors?.[0]}>
        <Input
          name={fields.firstName.name}
          required
          maxLength={70}
          autoComplete="off"
        />
      </Champ>
      <Champ label="Nom" requis erreur={fields.lastName.errors?.[0]}>
        <Input
          name={fields.lastName.name}
          required
          maxLength={70}
          autoComplete="off"
        />
      </Champ>
      <Champ
        label="Adresse e-mail professionnelle"
        requis
        erreur={fields.email.errors?.[0]}
        aide="Ex. nom@cabinet.be. Utilisez une adresse différente du compte admin."
      >
        <Input
          name={fields.email.name}
          type="email"
          inputMode="email"
          required
          maxLength={250}
          autoComplete="off"
          autoCapitalize="none"
          spellCheck={false}
          pattern={EMAIL_PATTERN}
        />
      </Champ>
      <Champ
        label="Type d'accès"
        aide={fields.kind.value === "house"
          ? "L’équipe partage et contresigne les devis facturés au client."
          : "L’architecte voit ses propres devis et démarre au premier palier."}
      >
        <NativeSelect name={fields.kind.name} defaultValue="architect">
          <option value="architect">{t("Architecte")}</option>
          <option value="house">{t("Compte Mikado Studio")}</option>
        </NativeSelect>
      </Champ>
      <div className="user-form-submit">
        <p>{t("Après la création, copiez le lien et envoyez-le à la personne invitée.")}</p>
        <Button name="intent" value="create" disabled={creating}>
          {creating ? t("Création…") : t("Créer l'accès")}
        </Button>
      </div>
    </Form>
  );
}
