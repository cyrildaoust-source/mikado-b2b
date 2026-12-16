/* eslint-disable eslint-comments/disable-enable-pair */
/* eslint-disable eslint-comments/no-unlimited-disable */
/* eslint-disable */
import type * as AdminTypes from './admin.types.js';

export type ShopQueryVariables = AdminTypes.Exact<{ [key: string]: never; }>;


export type ShopQuery = { shop: Pick<AdminTypes.Shop, 'name' | 'currencyCode' | 'taxesIncluded'> };

export type ProductsQueryVariables = AdminTypes.Exact<{
  query?: AdminTypes.InputMaybe<AdminTypes.Scalars['String']['input']>;
  after?: AdminTypes.InputMaybe<AdminTypes.Scalars['String']['input']>;
}>;


export type ProductsQuery = { productVariants: { nodes: Array<(
      Pick<AdminTypes.ProductVariant, 'id' | 'displayName' | 'sku' | 'taxable' | 'price'>
      & { product: (
        Pick<AdminTypes.Product, 'description' | 'productType' | 'vendor'>
        & { featuredMedia?: AdminTypes.Maybe<{ preview?: AdminTypes.Maybe<{ image?: AdminTypes.Maybe<Pick<AdminTypes.Image, 'url'>> }> }> }
      ), media: { nodes: Array<{ preview?: AdminTypes.Maybe<{ image?: AdminTypes.Maybe<Pick<AdminTypes.Image, 'url'>> }> }> } }
    )>, pageInfo: Pick<AdminTypes.PageInfo, 'hasNextPage' | 'endCursor'> } };

export type VariantsQueryVariables = AdminTypes.Exact<{
  ids: Array<AdminTypes.Scalars['ID']['input']> | AdminTypes.Scalars['ID']['input'];
}>;


export type VariantsQuery = { nodes: Array<AdminTypes.Maybe<(
    Pick<AdminTypes.ProductVariant, 'id' | 'displayName' | 'sku' | 'taxable' | 'price'>
    & { product: (
      Pick<AdminTypes.Product, 'description' | 'productType' | 'vendor'>
      & { featuredMedia?: AdminTypes.Maybe<{ preview?: AdminTypes.Maybe<{ image?: AdminTypes.Maybe<Pick<AdminTypes.Image, 'url'>> }> }> }
    ), media: { nodes: Array<{ preview?: AdminTypes.Maybe<{ image?: AdminTypes.Maybe<Pick<AdminTypes.Image, 'url'>> }> }> } }
  )>> };

export type CustomersQueryVariables = AdminTypes.Exact<{
  query?: AdminTypes.InputMaybe<AdminTypes.Scalars['String']['input']>;
  after?: AdminTypes.InputMaybe<AdminTypes.Scalars['String']['input']>;
}>;


export type CustomersQuery = { customers: { nodes: Array<(
      Pick<AdminTypes.Customer, 'id' | 'displayName'>
      & { defaultEmailAddress?: AdminTypes.Maybe<Pick<AdminTypes.CustomerEmailAddress, 'emailAddress'>>, defaultAddress?: AdminTypes.Maybe<Pick<AdminTypes.MailingAddress, 'address1' | 'address2' | 'city' | 'zip' | 'countryCodeV2' | 'company' | 'firstName' | 'lastName'>> }
    )>, pageInfo: Pick<AdminTypes.PageInfo, 'hasNextPage' | 'endCursor'> } };

export type CalculateMutationVariables = AdminTypes.Exact<{
  input: AdminTypes.DraftOrderInput;
}>;


export type CalculateMutation = { draftOrderCalculate?: AdminTypes.Maybe<{ calculatedDraftOrder?: AdminTypes.Maybe<(
      Pick<AdminTypes.CalculatedDraftOrder, 'taxesIncluded'>
      & { totalPriceSet: { presentmentMoney: Pick<AdminTypes.MoneyV2, 'amount' | 'currencyCode'> }, totalTaxSet: { presentmentMoney: Pick<AdminTypes.MoneyV2, 'amount' | 'currencyCode'> }, subtotalPriceSet: { presentmentMoney: Pick<AdminTypes.MoneyV2, 'amount' | 'currencyCode'> }, taxLines: Array<(
        Pick<AdminTypes.TaxLine, 'rate' | 'title'>
        & { priceSet: { presentmentMoney: Pick<AdminTypes.MoneyV2, 'amount' | 'currencyCode'> } }
      )>, lineItems: Array<(
        Pick<AdminTypes.CalculatedDraftOrderLineItem, 'uuid' | 'quantity'>
        & { discountedTotalSet: { presentmentMoney: Pick<AdminTypes.MoneyV2, 'amount' | 'currencyCode'> } }
      )> }
    )>, userErrors: Array<Pick<AdminTypes.UserError, 'field' | 'message'>> }> };

export type CreateMutationVariables = AdminTypes.Exact<{
  input: AdminTypes.DraftOrderInput;
}>;


export type CreateMutation = { draftOrderCreate?: AdminTypes.Maybe<{ draftOrder?: AdminTypes.Maybe<(
      Pick<AdminTypes.DraftOrder, 'id' | 'name'>
      & { totalPriceSet: { presentmentMoney: Pick<AdminTypes.MoneyV2, 'amount' | 'currencyCode'> } }
    )>, userErrors: Array<Pick<AdminTypes.UserError, 'field' | 'message'>> }> };

export type InspectDraftQueryVariables = AdminTypes.Exact<{
  id: AdminTypes.Scalars['ID']['input'];
  after?: AdminTypes.InputMaybe<AdminTypes.Scalars['String']['input']>;
}>;


export type InspectDraftQuery = { draftOrder?: AdminTypes.Maybe<(
    Pick<AdminTypes.DraftOrder, 'id' | 'name'>
    & { totalPriceSet: { presentmentMoney: Pick<AdminTypes.MoneyV2, 'amount' | 'currencyCode'> }, totalTaxSet: { presentmentMoney: Pick<AdminTypes.MoneyV2, 'amount' | 'currencyCode'> }, lineItems: { nodes: Array<(
        Pick<AdminTypes.DraftOrderLineItem, 'uuid' | 'quantity'>
        & { variant?: AdminTypes.Maybe<Pick<AdminTypes.ProductVariant, 'id'>>, discountedTotalSet: { presentmentMoney: Pick<AdminTypes.MoneyV2, 'amount' | 'currencyCode'> } }
      )>, pageInfo: Pick<AdminTypes.PageInfo, 'hasNextPage' | 'endCursor'> } }
  )> };

export type RecoverQueryVariables = AdminTypes.Exact<{
  query: AdminTypes.Scalars['String']['input'];
}>;


export type RecoverQuery = { draftOrders: { nodes: Array<Pick<AdminTypes.DraftOrder, 'id' | 'name'>> } };

interface GeneratedQueryTypes {
  "query Shop { shop { name currencyCode taxesIncluded } }": {return: ShopQuery, variables: ShopQueryVariables},
  "query Products($query:String,$after:String) { productVariants(first:20,query:$query,after:$after) { nodes { id displayName sku taxable price product { description productType vendor featuredMedia { preview { image { url } } } } media(first: 1) { nodes { preview { image { url } } } } } pageInfo { hasNextPage endCursor } } }": {return: ProductsQuery, variables: ProductsQueryVariables},
  "query Variants($ids:[ID!]!) { nodes(ids:$ids) { ... on ProductVariant { id displayName sku taxable price product { description productType vendor featuredMedia { preview { image { url } } } } media(first: 1) { nodes { preview { image { url } } } } } } }": {return: VariantsQuery, variables: VariantsQueryVariables},
  "query Customers($query:String,$after:String) { customers(first:20,query:$query,after:$after) { nodes { id displayName defaultEmailAddress { emailAddress } defaultAddress { address1 address2 city zip countryCodeV2 company firstName lastName } } pageInfo { hasNextPage endCursor } } }": {return: CustomersQuery, variables: CustomersQueryVariables},
  "query InspectDraft($id:ID!,$after:String) { draftOrder(id:$id) { id name totalPriceSet { presentmentMoney { amount currencyCode } } totalTaxSet { presentmentMoney { amount currencyCode } } lineItems(first:100,after:$after) { nodes { uuid quantity variant { id } discountedTotalSet { presentmentMoney { amount currencyCode } } } pageInfo { hasNextPage endCursor } } } }": {return: InspectDraftQuery, variables: InspectDraftQueryVariables},
  "query Recover($query:String!) { draftOrders(first:2,query:$query) { nodes { id name } } }": {return: RecoverQuery, variables: RecoverQueryVariables},
}

interface GeneratedMutationTypes {
  "mutation Calculate($input:DraftOrderInput!) { draftOrderCalculate(input:$input) { calculatedDraftOrder { totalPriceSet { presentmentMoney { amount currencyCode } } totalTaxSet { presentmentMoney { amount currencyCode } } subtotalPriceSet { presentmentMoney { amount currencyCode } } taxesIncluded taxLines { rate title priceSet { presentmentMoney { amount currencyCode } } } lineItems { uuid quantity discountedTotalSet { presentmentMoney { amount currencyCode } } } } userErrors { field message } } }": {return: CalculateMutation, variables: CalculateMutationVariables},
  "mutation Create($input:DraftOrderInput!) { draftOrderCreate(input:$input) { draftOrder { id name totalPriceSet { presentmentMoney { amount currencyCode } } } userErrors { field message } } }": {return: CreateMutation, variables: CreateMutationVariables},
}
declare module '@shopify/admin-api-client' {
  type InputMaybe<T> = AdminTypes.InputMaybe<T>;
  interface AdminQueries extends GeneratedQueryTypes {}
  interface AdminMutations extends GeneratedMutationTypes {}
}
