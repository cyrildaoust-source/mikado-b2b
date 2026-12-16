export const operations = {
  shop: /* GraphQL */ `query Shop { shop { name currencyCode taxesIncluded } }`,
  products:
    /* GraphQL */ `query Products($query:String,$after:String) { productVariants(first:20,query:$query,after:$after) { nodes { id displayName sku taxable price product { description productType vendor featuredMedia { preview { image { url } } } } media(first: 1) { nodes { preview { image { url } } } } } pageInfo { hasNextPage endCursor } } }`,
  variants:
    /* GraphQL */ `query Variants($ids:[ID!]!) { nodes(ids:$ids) { ... on ProductVariant { id displayName sku taxable price product { description productType vendor featuredMedia { preview { image { url } } } } media(first: 1) { nodes { preview { image { url } } } } } } }`,
  customers:
    /* GraphQL */ `query Customers($query:String,$after:String) { customers(first:20,query:$query,after:$after) { nodes { id displayName defaultEmailAddress { emailAddress } defaultAddress { address1 address2 city zip countryCodeV2 company firstName lastName } } pageInfo { hasNextPage endCursor } } }`,
  calculate:
    /* GraphQL */ `mutation Calculate($input:DraftOrderInput!) { draftOrderCalculate(input:$input) { calculatedDraftOrder { totalPriceSet { presentmentMoney { amount currencyCode } } totalTaxSet { presentmentMoney { amount currencyCode } } subtotalPriceSet { presentmentMoney { amount currencyCode } } taxesIncluded taxLines { rate title priceSet { presentmentMoney { amount currencyCode } } } lineItems { uuid quantity discountedTotalSet { presentmentMoney { amount currencyCode } } } } userErrors { field message } } }`,
  create:
    /* GraphQL */ `mutation Create($input:DraftOrderInput!) { draftOrderCreate(input:$input) { draftOrder { id name totalPriceSet { presentmentMoney { amount currencyCode } } } userErrors { field message } } }`,
  inspectDraft:
    /* GraphQL */ `query InspectDraft($id:ID!,$after:String) { draftOrder(id:$id) { id name totalPriceSet { presentmentMoney { amount currencyCode } } totalTaxSet { presentmentMoney { amount currencyCode } } lineItems(first:100,after:$after) { nodes { uuid quantity variant { id } discountedTotalSet { presentmentMoney { amount currencyCode } } } pageInfo { hasNextPage endCursor } } } }`,
  recover:
    /* GraphQL */ `query Recover($query:String!) { draftOrders(first:2,query:$query) { nodes { id name } } }`,
} as const;
