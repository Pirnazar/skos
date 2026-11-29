from __future__ import annotations

from datetime import UTC, datetime

from sqlalchemy import or_, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.context import StoreContext
from app.core.i18n import tr, tr_dict
from app.core.markets import enabled_markets
from app.core.schemas import CamelModel
from app.modules.catalog import service as catalog
from app.modules.catalog.queries import CatalogFilters, listing_query
from app.modules.catalog.schemas import CategoryOut, ProductSummaryOut
from app.modules.compliance.models import LegalDocument, MerchantLegalProfile
from app.modules.content.models import Banner, ContentPage, FaqItem, HomeBlock, PageStatus, StoreSetting


class MediaOut(CamelModel):
    url: str
    width: int
    height: int
    alt: str = ""
    is_demo: bool = False


class BannerOut(CamelModel):
    id: str
    placement: str
    title: str
    subtitle: str = ""
    cta_label: str | None = None
    link_url: str | None = None
    image: MediaOut | None = None
    mobile_image: MediaOut | None = None


class HomeBlockOut(CamelModel):
    id: str
    type: str
    title: str = ""
    subtitle: str = ""
    image: MediaOut | None = None
    settings: dict = {}
    products: list[ProductSummaryOut] | None = None
    categories: list[CategoryOut] | None = None


class BrandOut(CamelModel):
    name: str
    slogan: str
    logo_url: str | None = None
    logo_inverse_url: str | None = None


class HomeOut(CamelModel):
    brand: BrandOut
    hero: BannerOut | None = None
    banners: list[BannerOut]
    blocks: list[HomeBlockOut]


class PageSection(CamelModel):
    heading: str | None = None
    paragraphs: list[str]


class SellerOut(CamelModel):
    legal_name: str | None = None
    tax_id: str | None = None
    registration_number: str | None = None
    address: str | None = None
    email: str | None = None
    phone: str | None = None


class PageOut(CamelModel):
    slug: str
    title: str
    status: str
    intro: str | None = None
    sections: list[PageSection]
    seller: SellerOut | None = None
    seo_title: str | None = None
    seo_description: str | None = None
    updated_at: datetime


class FaqOut(CamelModel):
    id: str
    group: str
    question: str
    answer: str


class PublicSettingsOut(CamelModel):
    brand: BrandOut
    contacts: dict
    socials: dict
    seo: dict
    checkout: dict
    returns_policy: dict
    seller: SellerOut | None = None


class RegionOut(CamelModel):
    id: str
    name: str


class MarketOut(CamelModel):
    code: str
    currency: str
    default_locale: str
    phone_country_code: str
    phone_national_digits: int
    email_required: bool
    postal_code_required: bool
    postal_code_pattern: str | None
    regions: list[RegionOut]


class LegalDocumentOut(CamelModel):
    kind: str
    version: str
    title: str
    body: str
    url: str | None = None
    published_at: datetime | None = None
    is_legally_approved: bool


def media_out(media, alt: str = "") -> MediaOut | None:  # type: ignore[no-untyped-def]
    if media is None:
        return None
    return MediaOut(url=media.url, width=media.width, height=media.height, alt=alt or media.alt, is_demo=media.is_demo)


def banner_out(b: Banner, locale: str) -> BannerOut:
    title = tr(b, "title", locale)
    return BannerOut(
        id=str(b.id),
        placement=b.placement,
        title=title,
        subtitle=tr(b, "subtitle", locale),
        cta_label=tr(b, "cta_label", locale) or None,
        link_url=b.link_url,
        image=media_out(b.image, title),
        mobile_image=media_out(b.mobile_image, title),
    )


async def active_banners(session: AsyncSession, locale: str, placement: str | None = None) -> list[BannerOut]:
    now = datetime.now(UTC)
    stmt = select(Banner).where(
        Banner.is_published.is_(True),
        or_(Banner.starts_at.is_(None), Banner.starts_at <= now),
        or_(Banner.ends_at.is_(None), Banner.ends_at > now),
    )
    if placement:
        stmt = stmt.where(Banner.placement == placement)
    rows = (await session.scalars(stmt.order_by(Banner.placement, Banner.sort_order))).all()
    return [banner_out(b, locale) for b in rows]


async def get_setting(session: AsyncSession, key: str) -> dict:
    row = await session.get(StoreSetting, key)
    return dict(row.value) if row else {}


def brand_out(brand: dict, locale: str) -> BrandOut:
    return BrandOut(
        name=brand.get("name") or "SKOS",
        slogan=tr_dict(brand, "slogan", locale) or "Хороший стиль должен быть доступен каждому",
        logo_url=brand.get("logoUrl"),
        logo_inverse_url=brand.get("logoInverseUrl"),
    )


async def _block_products(session: AsyncSession, settings: dict, ctx: StoreContext) -> list[ProductSummaryOut]:
    source = settings.get("source", "popular")
    limit = max(1, min(int(settings.get("limit", 8)), 24))
    f = CatalogFilters(sort="popular")
    if source == "new":
        f.only_new, f.sort = True, "new"
    elif source == "collection" and settings.get("collection"):
        f.collection = str(settings["collection"])
    elif source == "category" and settings.get("category"):
        f.categories = [str(settings["category"])]
    stmt = listing_query(f, ctx.currency)
    if source == "bestseller":
        from app.modules.catalog.models import Product

        stmt = stmt.where(Product.is_bestseller.is_(True))
    elif source == "featured":
        from app.modules.catalog.models import Product

        stmt = stmt.where(Product.is_featured.is_(True))
    ids = list((await session.scalars(stmt.limit(limit))).all())
    return await catalog.summaries(session, ids, ctx)


async def home(session: AsyncSession, ctx: StoreContext) -> HomeOut:
    banners = await active_banners(session, ctx.locale)
    hero = next((b for b in banners if b.placement == "home_hero"), None)
    blocks_out = []
    blocks = (
        await session.scalars(select(HomeBlock).where(HomeBlock.is_published.is_(True)).order_by(HomeBlock.sort_order))
    ).all()
    categories_cache: list[CategoryOut] | None = None
    for block in blocks:
        title = tr(block, "title", ctx.locale)
        out = HomeBlockOut(
            id=str(block.id),
            type=block.type,
            title=title,
            subtitle=tr(block, "subtitle", ctx.locale),
            image=media_out(block.image, title),
            settings=block.settings or {},
        )
        if block.type in ("product_carousel", "featured_collection"):
            out.products = await _block_products(session, block.settings or {}, ctx)
        elif block.type == "categories":
            if categories_cache is None:
                categories_cache = await catalog.list_categories(session, ctx)
            wanted = (block.settings or {}).get("slugs")
            out.categories = [c for c in categories_cache if not wanted or c.slug in wanted]
        blocks_out.append(out)
    return HomeOut(
        brand=brand_out(await get_setting(session, "brand"), ctx.locale),
        hero=hero,
        banners=[b for b in banners if b.placement != "home_hero"],
        blocks=blocks_out,
    )


async def seller_out(session: AsyncSession) -> SellerOut | None:
    """Seller details are shown only once a lawyer has verified the profile — never placeholders."""
    profile = await session.scalar(select(MerchantLegalProfile).where(MerchantLegalProfile.is_active.is_(True)))
    if profile is None or not profile.is_verified:
        return None
    return SellerOut(
        legal_name=profile.legal_name,
        tax_id=profile.tax_id,
        registration_number=profile.registration_number,
        address=profile.legal_address,
        email=profile.support_email,
        phone=profile.support_phone,
    )


async def get_page(session: AsyncSession, slug: str, locale: str) -> PageOut | None:
    page = await session.scalar(
        select(ContentPage).where(
            ContentPage.slug == slug, ContentPage.status.in_((PageStatus.published, PageStatus.placeholder))
        )
    )
    if page is None:
        return None
    translated = (page.translations or {}).get(locale) or {}
    sections = translated.get("sections") if locale != "ru" else None
    return PageOut(
        slug=page.slug,
        title=tr(page, "title", locale),
        status=page.status,
        intro=tr(page, "intro", locale) or None,
        sections=[PageSection(**s) for s in (sections or page.sections or [])],
        seller=await seller_out(session) if page.show_seller_details else None,
        seo_title=page.seo_title,
        seo_description=page.seo_description,
        updated_at=page.updated_at,
    )


async def faq(session: AsyncSession, locale: str) -> list[FaqOut]:
    rows = (
        await session.scalars(
            select(FaqItem).where(FaqItem.is_published.is_(True)).order_by(FaqItem.group, FaqItem.sort_order)
        )
    ).all()
    return [
        FaqOut(id=str(f.id), group=f.group, question=tr(f, "question", locale), answer=tr(f, "answer", locale))
        for f in rows
    ]


async def public_settings(session: AsyncSession, locale: str) -> PublicSettingsOut:
    rows = {
        s.key: s.value
        for s in (await session.scalars(select(StoreSetting).where(StoreSetting.is_public.is_(True)))).all()
    }
    return PublicSettingsOut(
        brand=brand_out(rows.get("brand", {}), locale),
        contacts=rows.get("contacts", {}),
        socials=rows.get("socials", {"links": []}),
        seo=rows.get("seo", {}),
        checkout=rows.get("checkout", {}),
        returns_policy=rows.get("returns_policy", {}),
        seller=await seller_out(session),
    )


def markets(locale: str) -> list[MarketOut]:
    return [
        MarketOut(
            code=m.code,
            currency=m.currency,
            default_locale=m.default_locale,
            phone_country_code=m.phone_country_code,
            phone_national_digits=m.phone_national_digits,
            email_required=m.email_required,
            postal_code_required=m.postal_code_required,
            postal_code_pattern=m.postal_code_pattern,
            regions=[RegionOut(id=code, name=m.region_name(code, locale)) for code in m.regions],
        )
        for m in enabled_markets()
    ]


async def legal_document(session: AsyncSession, kind: str) -> LegalDocumentOut | None:
    doc = await session.scalar(
        select(LegalDocument).where(LegalDocument.kind == kind, LegalDocument.is_current.is_(True))
    )
    if doc is None:
        return None
    return LegalDocumentOut(
        kind=doc.kind,
        version=doc.version,
        title=doc.title,
        body=doc.body,
        url=doc.url,
        published_at=doc.published_at,
        is_legally_approved=doc.is_legally_approved,
    )
