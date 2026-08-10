import "server-only";

import { eq } from "drizzle-orm";
import { cache } from "react";
import { getDb } from "@/db";
import { products } from "@/db/schema";

export const DEFAULT_PRODUCT_SLUG = "default";

export const getDefaultProduct = cache(async function getDefaultProduct() {
  const [product] = await getDb()
    .select()
    .from(products)
    .where(eq(products.slug, DEFAULT_PRODUCT_SLUG))
    .limit(1);

  if (!product) {
    throw new Error(
      "The default product is missing. Apply the latest database migrations.",
    );
  }

  return product;
});
