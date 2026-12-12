"""
Module:   draft_preview
Purpose:  How long a draft business's read-only preview link lives
          (MEH-3377). Since MEH-3896 the link is a short code
          (services/share_links.py); the old signed JWT links stopped opening
          when MEH-4072 removed their decoder (every one had expired by 11/12).
Does NOT: decide who may see a draft (routers/producer_draft_preview.py reads
          the row and refuses anything that is not an ownerless draft), or
          grant any write. A preview link cannot claim a business, and a claim
          link is not a preview link: the share_links scope keeps them apart.
Related:  app/services/share_links.py (mint and resolve the code).
History:  MEH-3377 (creation) · MEH-4072 (mint moved to tests, then the JWT
          decode path removed once the last link sent had expired).
"""

# The same horizon as the claim link, so the two links an admin may send for
# one draft lapse together.
DRAFT_PREVIEW_TTL_DAYS = 14
