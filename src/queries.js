'use strict';

const PRODUCT_FIELDS = `
  id
  title
  descriptionHtml
  productType
  vendor
  tags
  options { name values }
  faq: metafield(namespace: "custom", key: "faq") { value }`;

const PRODUCTS = `#graphql
query FaqWriterProducts($first: Int!, $after: String, $query: String) {
  products(first: $first, after: $after, query: $query) {
    nodes {${PRODUCT_FIELDS}
    }
    pageInfo { hasNextPage endCursor }
  }
}`;

const PRODUCTS_BY_ID = `#graphql
query FaqWriterProductsById($ids: [ID!]!) {
  nodes(ids: $ids) {
    ... on Product {${PRODUCT_FIELDS}
    }
  }
}`;

const DEFINE_FAQ = `#graphql
mutation FaqWriterDefine($definition: MetafieldDefinitionInput!) {
  metafieldDefinitionCreate(definition: $definition) {
    createdDefinition { id }
    userErrors { field message code }
  }
}`;

const SET_FAQ = `#graphql
mutation FaqWriterSet($metafields: [MetafieldsSetInput!]!) {
  metafieldsSet(metafields: $metafields) {
    metafields { id }
    userErrors { field message code }
  }
}`;

module.exports = { PRODUCTS, PRODUCTS_BY_ID, DEFINE_FAQ, SET_FAQ };
