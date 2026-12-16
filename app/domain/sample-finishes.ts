import type { SampleItemInput } from "./samples";
import { fold } from "./search-fold";

type Finish = {
  id: string;
  sku: string | null;
  image?: string;
  title: string;
  selectedOptions?: { name: string; value: string }[];
};
type Option = { name: string; optionValues: { name: string; swatch?: { color: string | null } | null }[] };

export type FinishGroup = {
  id: string;
  vendor: string;
  title: string;
  image: string;
  more: boolean;
  finishes: { id: string; finish: string; sku: string; color: string; image?: string }[];
};

export function sampleGroup(
  product: Pick<FinishGroup, "id" | "title" | "vendor" | "image">,
  variants: Finish[],
  options: Option[],
  more: boolean,
  query: string,
): FinishGroup {
  const finishes = variants.map((v) => {
    const color = v.selectedOptions
      ?.map(
        (choice) =>
          options.find((opt) => opt.name === choice.name)?.optionValues.find((o) => o.name === choice.value)
            ?.swatch?.color,
      )
      .find((value) => value && /^#[0-9a-f]{6}$/i.test(value));
    return {
      id: v.id,
      finish: v.title === "Default Title" ? "" : v.title,
      sku: v.sku || "",
      color: color || "",
      ...(v.image && { image: v.image }),
    };
  });
  const terms = fold(query).split(" ").filter(Boolean);
  const hits = finishes.filter((v) => {
    const words = fold([product.vendor, product.title, v.finish, v.sku].join(" "));
    return terms.every((term) => words.includes(term));
  });
  return { ...product, more, finishes: hits.length ? hits : finishes };
}

export function sampleItem(group: FinishGroup, choice: FinishGroup["finishes"][number]): SampleItemInput {
  return {
    vendor: group.vendor,
    productId: group.id,
    title: group.title,
    image: choice.image || group.image,
    variantId: choice.id,
    finish: choice.finish,
    sku: choice.sku,
  };
}
