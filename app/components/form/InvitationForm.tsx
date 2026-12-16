import { getFormProps, useForm } from "@conform-to/react";
import { Form } from "react-router";
import { EMAIL_PATTERN } from "../../domain/form-messages";
import { parseInvitation } from "../../domain/invitation";
import { Button } from "../ui/button";
import { Input } from "../ui/input";
import { NativeSelect } from "../ui/native-select";
import { Champ } from "./Champ";

export default function InvitationForm({ count }: { count: number }) {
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
        aide="Exemple : nom@cabinet.be. Le lien d'invitation est lié à cette adresse."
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
      <Champ label="Type d'accès">
        <NativeSelect name={fields.kind.name} defaultValue="architect">
          <option value="architect">Architecte</option>
          <option value="house">
            Compte Mikado Studio (devis communs à l'équipe, facturés au client)
          </option>
        </NativeSelect>
      </Champ>
      <Button name="intent" value="create">
        Créer l'accès
      </Button>
      <p className="user-form-help">
        Utilisez une adresse différente du compte admin. Envoyez le lien créé à la personne invitée. Un
        architecte voit ses propres devis et démarre au premier palier. Les membres de Mikado Studio
        peuvent consulter et contresigner les devis de toute l’équipe.
      </p>
    </Form>
  );
}
