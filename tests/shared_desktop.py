"""Render the actual assistant with a read-only transport and Mac runtime."""
import json, subprocess
from urllib.parse import urlsplit, unquote
import memory_vertical as test


class Bridge(test.Bridge):
    operation = ""

    def invoke(self, raw):
        body = json.loads(raw)
        if body.get("op") == "queryMemory" and body.get("action") == "knowledge.v1":
            op = body.get("operation")
            assert op in {
                "get_briefing",
                "get_handoff",
                "get_connections",
                "semantic_search",
                "get_thread_summary",
            }
            assert set(body["projects"]) <= {test.PROJECT, "orgmap-3b2595"}
            r = subprocess.run(
                ["/usr/bin/python3", "-B", str(self.runtime / "bordo_runtime.py")],
                input=raw,
                text=True,
                capture_output=True,
                timeout=85,
                check=True,
            )
            result = json.loads(r.stdout)
            self.operation = op
            print(op, len(result.get("records", [])), flush=True)
            return r.stdout
        return super().invoke(raw)


def journey(page, dist, host):
    def asset(route):
        url = urlsplit(route.request.url)
        path = (dist / unquote(url.path).lstrip("/")).resolve()
        if url.netloc == "bordo.invalid" and dist in path.parents and path.is_file():
            route.fulfill(path=str(path))
        else:
            route.abort()

    page.route("**/*", asset)
    page.expose_function("bordoReadOnly", host.invoke)
    page.add_init_script(test.BOOT)
    page.set_default_timeout(15000)
    page.goto(test.ORIGIN + "/index.html")
    page.locator("html[data-qa-loaded=true]").wait_for(state="attached", timeout=35000)
    page.get_by_role("button", name="Assistente", exact=True).first.click()
    page.locator("aside[data-bordo-assistant]").get_by_label(
        "Consultar memória local do projeto"
    ).click()
    box = page.locator('[aria-label="Memória local do projeto"]')
    box.get_by_label("Projeto da consulta").select_option(value=test.PROJECT)

    def click(text, op):
        host.step = text
        box.get_by_role("button", name=text, exact=True).first.click()
        box.locator("[role=status][aria-busy=false] article").first.wait_for(
            timeout=90000
        )
        assert host.operation == op
        assert box.evaluate("(el)=>el.scrollWidth<=el.clientWidth+2")

    click("Panorama", "get_briefing")
    click("Retomar", "get_handoff")
    box.get_by_label("Comparar com outro projeto").select_option(value="orgmap-3b2595")
    click("Conexões", "get_connections")
    box.get_by_label("Pergunta sobre o projeto").fill("Graphiti")
    click("Busca semântica", "semantic_search")
    click("Ver resumo", "get_thread_summary")
    box.get_by_role("button", name="Voltar aos resultados").click()
    box.get_by_role("button", name="Abrir no Atlas").first.click()
    page.get_by_role("region", name="Evidência da memória").wait_for()
    print("OK · panorama, retomada, comparação, busca, resumo e foco no Atlas")


if __name__ == "__main__":
    test.Bridge = Bridge
    test.journey = journey
    test.main()
