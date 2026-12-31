from app.models.models import Producer
def f(p: Producer) -> None:
    reveal_type(p.name); reveal_type(p.city); reveal_type(p.images); reveal_type(p.products)
